import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { mockFetchRoute, mockQortalAction, qortalCalls } from '../../../test/setup'
import { store } from '../../../state/store'
import { setReadState } from '../../../state/features/mailSlice'
import { resetNameCache } from '../../../utils/nameCache'
import { resetSentRecipientCache } from '../../../utils/sentRecipientCache'
import { objectToBase64 } from '../../../utils/toBase64'
import { resetEarlierMessagesCache } from '../earlierMessages'
import { publishMailIndex, resetMailIndexStore, sentIndexKey } from '../mailIndexStore'
import { resetMailIndexLoads } from '../mailIndexes'
import { BODY_RETRY_DELAYS_MS, bodyOfRow, requestBodies, retryBody, stopBodies } from './bodyStore'
import { getConversationState, recordSentMail, resetConversations } from './conversationStore'
import { ConversationSync } from './ConversationSync'

const address = 'QmeAddress'
const id = (to: string, sendId: string) => `_mail_qortal_qmail_${to.slice(0, 20)}_AbCd12_mail_${sendId}`
const row = (user: string, to: string, sendId: string, createdAt = 1) => ({ user, id: id(to, sendId), createdAt })
const mail = (subject: string, fields = {}) => ({
  subject,
  createdAt: 1,
  version: 1,
  attachments: [],
  textContentV2: '<p>text</p>',
  generalData: { thread: [], threadV2: [] },
  recipient: 'me',
  ...fields,
})
const flush = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const names = (index = getConversationState().index) => index.conversations.map(c => c.participants)

/** What the node has: identifier → mail, or a function that throws. */
let resources: Record<string, any>

beforeEach(() => {
  resetConversations()
  resetEarlierMessagesCache()
  resetMailIndexStore()
  resetMailIndexLoads()
  resetNameCache()
  resetSentRecipientCache()
  store.dispatch(setReadState({ address, entries: {} }))
  resources = {}
  mockQortalAction('GET_NAME_DATA', (request: any) => ({ name: request.name, owner: `Q${request.name}owner` }))
  mockQortalAction('GET_ACCOUNT_DATA', (request: any) => ({ publicKey: `pk-${request.address}` }))
  mockQortalAction('FETCH_QDN_RESOURCE', (request: any) => {
    const found = resources[request.identifier]
    if (found === undefined) throw new Error('Data unavailable. Please try again later.')
    return typeof found === 'string' ? found : request.identifier
  })
  mockQortalAction('DECRYPT_DATA', (request: any) => {
    const found = resources[request.encryptedData]
    if (found === null || found === undefined) throw new Error('not for this key')
    return objectToBase64(found)
  })
  mockFetchRoute('/arbitrary/resources/search', [])
})

describe('the body queue', () => {
  it('fetches two at a time, each once, and what was asked for last goes first', async () => {
    const rows = ['1', '2', '3', '4'].map(n => row('alice', 'me', n))
    let active = 0
    let most = 0
    rows.forEach(r => (resources[r.id] = mail('x')))
    mockQortalAction('FETCH_QDN_RESOURCE', async (request: any) => {
      active += 1
      most = Math.max(most, active)
      await new Promise(resolve => setTimeout(resolve, 5))
      active -= 1
      return request.identifier
    })
    // Rows ask one by one in the same turn, and keep their order.
    rows.slice(0, 3).forEach(r => requestBodies([r], ['me']))
    await Promise.resolve()
    requestBodies([rows[3], rows[0]], ['me'])
    await vi.waitFor(() => expect(rows.every(r => bodyOfRow(r)?.status === 'loaded')).toBe(true))
    expect(qortalCalls('FETCH_QDN_RESOURCE').map(call => call.identifier)).toEqual([rows[0], rows[1], rows[3], rows[2]].map(r => r.id))
    expect(most).toBe(2)
  })

  it('writes nothing to this device and nothing to the store of opened mail', async () => {
    const only = row('alice', 'me', 'quiet')
    resources[only.id] = mail('Secret')
    requestBodies([only], ['me'])
    await vi.waitFor(() => expect(bodyOfRow(only)?.status).toBe('loaded'))
    expect(Object.keys(localStorage)).toEqual([])
    expect(store.getState().mail.hashMapMailMessages[only.id]).toBeUndefined()
    expect(qortalCalls('ENCRYPT_DATA')).toEqual([])
  })

  it('tries again by itself while the node fetches it, then on request', async () => {
    vi.useFakeTimers()
    try {
      const late = row('alice', 'me', 'late')
      requestBodies([late], ['me'])
      await vi.advanceTimersByTimeAsync(BODY_RETRY_DELAYS_MS[0] + BODY_RETRY_DELAYS_MS[1] + 100)
      expect(qortalCalls('FETCH_QDN_RESOURCE')).toHaveLength(3)
      expect(bodyOfRow(late)?.status).toBe('unavailable')
      resources[late.id] = mail('Here')
      retryBody(late, ['me'])
      await vi.advanceTimersByTimeAsync(10)
      expect(bodyOfRow(late)?.message.subject).toBe('Here')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not let mail the node is still downloading hold up mail it has', async () => {
    mockQortalAction('GET_QDN_RESOURCE_STATUS', { status: 'DOWNLOADING' })
    const [first, second, here] = ['x1', 'x2', 'x3'].map(sendId => row('alice', 'me', sendId))
    resources[here.id] = mail('Here')
    requestBodies([first, second, here], ['me'])
    await waitFor(() => expect(bodyOfRow(here)?.status).toBe('loaded'))
    expect(bodyOfRow(first)?.status).toBe('retrying')
    expect(qortalCalls('GET_QDN_RESOURCE_STATUS')).toHaveLength(0)
  })

  it('does not try again after the view was turned off', async () => {
    vi.useFakeTimers()
    try {
      const late = row('alice', 'me', 'late-off')
      requestBodies([late], ['me'])
      await Promise.resolve()
      stopBodies()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(qortalCalls('FETCH_QDN_RESOURCE')).toHaveLength(1)
      expect(bodyOfRow(late)).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('stopping forgets what has not started, so it can be asked for again', async () => {
    const rows = ['a', 'b', 'c'].map(n => row('alice', 'me', n))
    rows.forEach(r => (resources[r.id] = mail('x')))
    requestBodies(rows, ['me'])
    await Promise.resolve()
    stopBodies()
    await vi.waitFor(() => expect(bodyOfRow(rows[1])?.status).toBe('loaded'))
    expect(bodyOfRow(rows[2])).toBeUndefined()
    expect(qortalCalls('FETCH_QDN_RESOURCE')).toHaveLength(2)
  })

  it('says so when a mail was not encrypted to this account', async () => {
    const other = row('alice', 'me', 'other')
    resources[other.id] = null
    requestBodies([other], ['me'])
    await vi.waitFor(() => expect(bodyOfRow(other)?.status).toBe('unableToDecrypt'))
  })
})

describe('mail sent just now', () => {
  it('is a conversation at once, from the publish request', async () => {
    const body = mail('Trip', { to: ['alice'], cc: ['bob'], recipient: 'alice', createdAt: 77 })
    const data64 = await objectToBase64(body)
    recordSentMail({
      action: 'PUBLISH_MULTIPLE_QDN_RESOURCES',
      resources: [
        { service: 'ATTACHMENT_PRIVATE', name: 'me', identifier: 'attachments_qmail_a_b', data64: 'xxxx' },
        { service: 'MAIL_PRIVATE', name: 'me', identifier: id('alice', 'one'), data64 },
        { service: 'MAIL_PRIVATE', name: 'me', identifier: id('bob', 'one'), data64 },
        { service: 'MAIL_PRIVATE', name: 'me', identifier: 'qortal_qmail_thmsg_group7_t_u', data64 },
      ],
    })
    expect(getConversationState().sentNow.map(r => r.id)).toEqual([id('alice', 'one'), id('bob', 'one')])
    renderSync({ sent: [] })
    await flush()
    expect(names()).toEqual([['alice', 'bob']])
    expect(getConversationState().index.conversations[0].messages).toHaveLength(1)
  })

  it('ignores a request it cannot read', () => {
    recordSentMail(undefined)
    recordSentMail({ resources: [{ service: 'MAIL_PRIVATE', name: 'me', identifier: id('alice', 'x'), data64: '%%%' }] })
    expect(getConversationState().sentNow).toEqual([])
  })
})

const own = ['me']
const NONE: any = {}
const ignore = () => undefined
function renderSync({ inbox = [], sent, opened = NONE }: { inbox?: any[]; sent?: any[]; opened?: any }) {
  if (sent) publishMailIndex(sentIndexKey(own), sent)
  return render(
    <Provider store={store}>
      <ConversationSync address={address} archived={{}} onArchive={ignore} onUnarchive={ignore} inboxRows={inbox} ownNames={own} sentNames={own} openedMessages={opened} />
    </Provider>
  )
}

describe('the sync', () => {
  it('shows nothing of the account before when another one signs in', async () => {
    const view = renderSync({ inbox: [row('alice', 'me', 'in')], sent: [] })
    await flush()
    expect(names()).toEqual([['alice']])
    view.rerender(
      <Provider store={store}>
        <ConversationSync address="Qother" archived={{}} onArchive={ignore} onUnarchive={ignore} inboxRows={[]} ownNames={['them']} sentNames={['them']} openedMessages={NONE} />
      </Provider>
    )
    await flush()
    expect(names()).toEqual([])
  })

  it('puts received and sent mail together, and reuses mail that was opened', async () => {
    const received = row('alice', 'me', 'in', 5)
    renderSync({ inbox: [received], sent: [row('me', 'alice', 'out', 9)], opened: { [received.id]: { ...mail('Opened'), ...received, isValid: true } } })
    await flush()
    const [conversation] = getConversationState().index.conversations
    expect(conversation.messages.map(m => m.mine)).toEqual([false, true])
    expect(conversation.topics.map(t => t.label)).toEqual(['Opened'])
    expect(qortalCalls('FETCH_QDN_RESOURCE')).toEqual([])
  })

  it('looks a cut recipient name up once', async () => {
    const long = 'A name that is longer than twenty'
    mockQortalAction('GET_NAME_DATA', () => ({}))
    mockQortalAction('SEARCH_NAMES', [{ name: long, owner: 'QlongAbCd12' }])
    renderSync({ inbox: [row(long, 'me', 'in')], sent: [row('me', long, 'o1'), row('me', long, 'o2')] })
    await waitFor(() => expect(names()).toEqual([[long]]))
    expect(qortalCalls('SEARCH_NAMES')).toHaveLength(1)
  })

  it('counts mail its sender deleted as read', async () => {
    const gone = row('alice', 'me', 'gone')
    resources[gone.id] = 'D'
    renderSync({ inbox: [gone], sent: [] })
    requestBodies([gone], own)
    await waitFor(() => expect(store.getState().mail.readState[gone.id]).toBeGreaterThan(0))
    expect(names()).toEqual([])
  })

  it('leaves out mail deleted in the Sent view', async () => {
    const sent = row('me', 'alice', 'del')
    localStorage.setItem('qmail_deleted_sent_me', JSON.stringify([sent.id]))
    renderSync({ sent: [sent] })
    await flush()
    expect(names()).toEqual([])
  })
})
