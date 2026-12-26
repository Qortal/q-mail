import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import Quill from 'quill'
import { HubThemeProvider } from '../../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../../theme/qplus-theme'
import { fetchedUrls, mockFetchRoute, mockQortalAction, qortalCalls } from '../../../test/setup'
import { store } from '../../../state/store'
import { addUser } from '../../../state/features/authSlice'
import { setReadState, markRead } from '../../../state/features/mailSlice'
import { createConversationIndexer } from '../../../conversations/conversationIndex'
import { conversationKey } from '../../../conversations/participants'
import { base64ToUint8Array, uint8ArrayToObject } from '../../../utils/toBase64'
import { resetNameCache } from '../../../utils/nameCache'
import { resetPinnedTopicsSession } from '../../../utils/pinnedTopics'
import { resetEarlierMessagesCache } from '../earlierMessages'
import { NewMessage } from '../NewMessage'
import { seedBody } from './bodyStore'
import { ConversationFeed } from './ConversationFeed'
import { ConversationList } from './ConversationList'
import { getConversationState, resetConversations, setConversationState, type ConversationState } from './conversationStore'
import { applyMoves, MoveToast } from './moves'
import { resolveArchived, resolveOpen, type OpenConversation } from './openConversation'

const OWN = ['me', 'shop']
const address = 'QmeAddress'
const DAY = 86_400_000
const start = new Date(2026, 7, 3, 12, 0).getTime()
const id = (to: string, sendId: string) => `_mail_qortal_qmail_${to}_AbCd12_mail_${sendId}`

interface Fixture { from: string; to: string[]; cc?: string[]; at: number; subject?: string; html?: string; send: string; reply?: string; locked?: boolean; attachments?: any[] }
let rows: Array<{ user: string; id: string; createdAt: number }>
const bodies = new Map<string, any>()

function setUp(mails: Fixture[], archived: string[] = [], state: Partial<ConversationState> = {}) {
  bodies.clear()
  rows = mails.map(m => ({ user: m.from, id: id(OWN.includes(m.from) ? m.to[0] : [...m.to, ...(m.cc ?? [])].find(name => OWN.includes(name)) ?? 'me', m.send), createdAt: m.at }))
  mails.forEach((m, i) => {
    if (m.locked) return
    const body = {
      id: rows[i].id, user: m.from, isValid: true, subject: m.subject ?? '', createdAt: m.at, version: 1, attachments: m.attachments ?? [],
      textContentV2: m.html ?? `<p>${m.send}</p>`, to: m.to, cc: m.cc ?? [], recipient: m.to[0],
      generalData: { thread: [], threadV2: m.reply ? [{ reference: { identifier: rows[mails.findIndex(x => x.send === m.reply)].id, name: mails.find(x => x.send === m.reply)!.from, service: 'MAIL_PRIVATE' } }] : [] },
    }
    bodies.set(rows[i].id, body)
    seedBody(rows[i], body)
  })
  const index = createConversationIndexer().update({
    inboxRows: rows.filter(r => !OWN.includes(r.user)),
    sentRows: rows.filter(r => OWN.includes(r.user)),
    ownNames: new Set(OWN),
    bodyOf: r => (bodies.has(r.id) ? { status: 'loaded', message: bodies.get(r.id) } : undefined),
    isArchived: identifier => archived.some(send => identifier.endsWith(`_${send}`)),
  })
  setConversationState({ index, ready: true, sentStatus: 'ready', ...state })
}

// jsdom measures no text, and the editor asks when it gets the focus.
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

const wrap = (node: React.ReactNode) => (
  <Provider store={store}>
    <MemoryRouter>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>{node}</HubThemeProvider>
    </MemoryRouter>
  </Provider>
)

const feedProps = () => ({
  onComposerChange: vi.fn(), ownNames: OWN, onePane: false, hidden: false, onClose: vi.fn(), onMarkRead: vi.fn(), onMarkUnread: vi.fn(), onArchive: vi.fn(), onUnarchive: vi.fn(), onForward: vi.fn(), onOpenFull: vi.fn(), onNewestReceived: vi.fn(),
})
const opened = (...people: string[]): OpenConversation => ({ token: 1, key: conversationKey(people), message: null, marked: new Set() })
const renderFeed = (open: OpenConversation, overrides = {}) => {
  const props = { ...feedProps(), ...overrides }
  return { props, ...render(wrap(<><ConversationFeed open={open} {...props} /><MoveToast /></>)) }
}
const listProps = () => ({ ownNames: OWN, openConversation: null, onOpen: vi.fn(), showArchive: false, onShowArchive: vi.fn(), status: 'ready' as const, onRetry: vi.fn(), emptyHint: 'hint', onCompose: vi.fn() })
const bubbles = () => screen.getAllByRole('article').map(node => node.textContent || '')

beforeEach(() => {
  resetConversations()
  resetPinnedTopicsSession()
  resetEarlierMessagesCache()
  resetNameCache()
  store.dispatch(addUser({ name: 'me', address, names: OWN.map(name => ({ name })) } as any))
  store.dispatch(setReadState({ address, entries: {} }))
  mockQortalAction('GET_NAME_DATA', (request: any) => ({ name: request.name, owner: `Q${request.name}owner` }))
  mockQortalAction('GET_ACCOUNT_DATA', (request: any) => ({ publicKey: `pk-${request.address}` }))
  mockQortalAction('SEARCH_NAMES', [])
  mockQortalAction('GET_QDN_RESOURCE_URL', '')
  mockQortalAction('FETCH_QDN_RESOURCE', () => {
    throw new Error('Data unavailable')
  })
  mockFetchRoute('/arbitrary/', [])
})

const chat: Fixture[] = [
  { from: 'alice', to: ['me'], at: start, subject: 'Lunch', send: 'first', html: '<p>Shall we have lunch?</p>' },
  { from: 'me', to: ['alice'], at: start + 60_000, subject: 'Re: Lunch', send: 'second', reply: 'first', html: '<p>Sure</p>' },
  { from: 'alice', to: ['me'], at: start + DAY, subject: 'Trip', send: 'third', html: '<p>Trip plan</p>' },
  { from: 'bob', to: ['me'], at: start + 10, subject: 'Hi', send: 'bobs', html: '<p>Hi from bob</p>' },
]

describe('the conversation list', () => {
  it('shows a row per person with the last message and what is unread, newest first', () => {
    setUp(chat)
    store.dispatch(markRead({ ids: [rows[3].id] }))
    render(wrap(<ConversationList {...listProps()} />))
    const items = within(screen.getByRole('list', { name: 'Conversations' })).getAllByRole('button')
    expect(items.map(item => item.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^2 unread\. alice\. Trip plan\./),
      expect.stringMatching(/^bob\. Hi from bob\./),
    ])
  })

  it('marks the own last message and names the writer in a group', () => {
    setUp([
      chat[0], chat[1],
      { from: 'bob', to: ['me'], cc: ['carol'], at: start, subject: 'Group', send: 'g1', html: '<p>Hello all</p>' },
    ])
    const { container } = render(wrap(<ConversationList {...listProps()} />))
    expect(container.textContent).toContain('You: Sure')
    expect(container.textContent).toContain('bob: Hello all')
    expect(container.textContent).toContain('bob, carol')
  })

  it('has one Tab stop; arrows, Home and End move, Enter opens', () => {
    setUp(chat)
    const props = listProps()
    render(wrap(<ConversationList {...props} />))
    const items = screen.getAllByRole('button')
    expect(items.map(item => item.tabIndex)).toEqual([0, -1])
    act(() => items[0].focus())
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    expect(items.map(item => item.tabIndex)).toEqual([-1, 0])
    fireEvent.keyDown(items[1], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1], { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.click(items[0])
    expect(props.onOpen.mock.calls[0][0].participants).toEqual(['alice'])
  })

  it('finds people by name and shows nothing when nobody matches', () => {
    setUp(chat)
    const { rerender, container } = render(wrap(<ConversationList {...listProps()} filter="BO" />))
    expect(screen.getByRole('heading', { name: 'People' })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    rerender(wrap(<ConversationList {...listProps()} filter="zed" />))
    expect(container.querySelector('ul')).toBeNull()
  })

  it('says when sent mail is missing, and Try again asks for it', () => {
    setUp(chat)
    act(() => setConversationState({ sentStatus: 'error' }))
    render(wrap(<ConversationList {...listProps()} />))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(getConversationState()).toMatchObject({ sentAttempt: 1, sentStatus: 'loading' })
  })
})

describe('the open conversation', () => {
  it('shows both sides in order, with days and topics', () => {
    setUp(chat)
    renderFeed(opened('alice'))
    const texts = bubbles()
    expect(texts).toHaveLength(3)
    expect(texts[0]).toContain('Shall we have lunch?')
    expect(texts[1]).toContain('Sure')
    expect(texts[2]).toContain('Trip plan')
    const feed = within(screen.getByRole('region', { name: 'Messages with alice' }))
    expect(feed.getAllByRole('heading', { level: 2 })).toHaveLength(2)
    expect(within(screen.getByRole('group', { name: 'Topics' })).getAllByRole('button').map(chip => chip.textContent)).toEqual(['New topic', 'All · 3', 'Trip · 1', 'Lunch · 2'])
  })

  it('filters by topic and back', () => {
    setUp(chat)
    renderFeed(opened('alice'))
    const chip = (name: RegExp) => within(screen.getByRole('group', { name: 'Topics' })).getByRole('button', { name })
    fireEvent.click(chip(/^Lunch/))
    expect(bubbles()).toHaveLength(2)
    expect(chip(/^Lunch/).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Message in Lunch' })).toBeTruthy()
    fireEvent.click(chip(/^All/))
    expect(bubbles()).toHaveLength(3)
  })

  it('is back on the same topic after the full message', async () => {
    setUp(chat)
    const open = opened('alice')
    const first = renderFeed(open)
    fireEvent.click(screen.getByRole('button', { name: 'Trip · 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'More actions for this message' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /full message/i }))
    expect(first.props.onOpenFull).toHaveBeenCalled()
    first.unmount()
    const second = renderFeed(open)
    expect(screen.getByRole('button', { name: 'Trip · 1' }).getAttribute('aria-pressed')).toBe('true')
    second.unmount()
    // Opened again from the list, it starts over.
    renderFeed({ ...opened('alice'), token: 2 })
    expect(screen.getByRole('button', { name: 'All · 3' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('marks what it shows read once, so Mark as unread stays', async () => {
    setUp(chat)
    const onMarkRead = vi.fn((items: any[]) => store.dispatch(markRead({ ids: items.map(item => item.id) })))
    const onMarkUnread = vi.fn()
    const open = opened('alice')
    const view = renderFeed(open, { onMarkRead, onMarkUnread })
    expect(onMarkRead.mock.calls.flat(2).map((item: any) => item.id)).toEqual([rows[0].id, rows[2].id])
    fireEvent.click(screen.getAllByRole('button', { name: 'More actions for this message' })[0])
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as unread' }))
    expect(onMarkUnread).toHaveBeenCalledWith([{ id: rows[0].id }])
    act(() => void store.dispatch({ type: 'mail/markUnread', payload: { ids: [rows[0].id] } }))
    // The reader took its place and it came back.
    view.unmount()
    renderFeed(open, { onMarkRead, onMarkUnread })
    expect(onMarkRead).toHaveBeenCalledTimes(1)
  })

  it('marks nothing while Settings covers it, nor mail that is still locked', () => {
    setUp([chat[0], { ...chat[2], locked: true }])
    const first = renderFeed(opened('alice'), { hidden: true })
    expect(first.props.onMarkRead).not.toHaveBeenCalled()
    first.unmount()
    const second = renderFeed(opened('alice'))
    expect(second.props.onMarkRead.mock.calls).toEqual([[[{ id: rows[0].id }]]])
  })

  it('folds quoted history away', () => {
    setUp([{ ...chat[0], html: '<p>Agreed</p><p>On 2026-08-01 10:00:00, me wrote:</p><blockquote>the old text</blockquote>' }])
    renderFeed(opened('alice'))
    expect(bubbles()[0]).not.toContain('the old text')
    fireEvent.click(screen.getByRole('button', { name: 'Show quoted text' }))
    expect(bubbles()[0]).toContain('the old text')
  })

  it('shows 30 messages at most when years of sent mail arrive later', () => {
    const received = Array.from({ length: 10 }, (_, i) => ({ from: 'alice', to: ['me'], at: start + i * DAY, subject: 'Many', send: `r${i}` }))
    setUp(received)
    renderFeed(opened('alice'))
    expect(bubbles()).toHaveLength(10)
    act(() => setUp([...received, ...Array.from({ length: 200 }, (_, i) => ({ from: 'me', to: ['alice'], at: start + 1000 + i * 1000, subject: 'Many', send: `s${i}` }))]))
    expect(bubbles()).toHaveLength(30)
  })

  it('older messages can be asked for while one is still missing', () => {
    setUp(Array.from({ length: 40 }, (_, i) => ({ from: 'alice', to: ['me'], at: start + i * 1000, subject: 'Many', send: `n${i}`, locked: i === 39 })))
    renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Load older messages' }))
    expect(bubbles()).toHaveLength(40)
  })

  it('shows 30 messages and older ones on request', () => {
    setUp(Array.from({ length: 70 }, (_, i) => ({ from: 'alice', to: ['me'], at: start + i * 1000, subject: 'Many', send: `n${i}` })))
    renderFeed(opened('alice'))
    expect(bubbles()).toHaveLength(30)
    expect(bubbles()[29]).toContain('n69')
    fireEvent.click(screen.getByRole('button', { name: 'Load older messages' }))
    expect(bubbles()).toHaveLength(60)
    fireEvent.click(screen.getByRole('button', { name: 'Load older messages' }))
    expect(bubbles()).toHaveLength(70)
    expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull()
  })

  it('follows a mail that turns out to be a group mail', () => {
    setUp([{ from: 'alice', to: ['me'], cc: ['bob'], at: start, subject: 'Trip', send: 'g' }])
    renderFeed({ ...opened('alice'), message: { user: 'alice', id: rows[0].id } })
    expect(screen.getByRole('region', { name: 'Messages with alice, bob' })).toBeTruthy()
  })

  it('does not break on a message with odd content', () => {
    setUp([chat[0]])
    bodies.get(rows[0].id).textContentV2 = { not: 'text' }
    bodies.get(rows[0].id).attachments = 'none'
    renderFeed(opened('alice'))
    expect(bubbles()).toHaveLength(1)
  })
})

// ---- sending ---------------------------------------------------------------
const writeAndSend = async (container: HTMLElement, sendLabel: string, subject?: string) => {
  const editor = await waitFor(() => {
    const node = container.querySelector('.ql-container')
    if (!node) throw new Error('no editor yet')
    return node as HTMLElement
  })
  act(() => {
    ;(Quill.find(editor) as Quill).insertText(0, 'My answer', 'user')
  })
  if (subject !== undefined) fireEvent.change(screen.getByPlaceholderText('Topic name'), { target: { value: subject } })
  const send = screen.getByRole('button', { name: sendLabel }) as HTMLButtonElement
  await waitFor(() => expect(send.disabled).toBe(false))
  fireEvent.click(send)
  await waitFor(() => expect(qortalCalls('PUBLISH_MULTIPLE_QDN_RESOURCES')).toHaveLength(1))
  return qortalCalls('PUBLISH_MULTIPLE_QDN_RESOURCES')[0]
}

/** The request with everything random or timed made equal. */
const comparable = (request: any) => ({
  ...request,
  resources: request.resources.map((resource: any) => {
    const body = uint8ArrayToObject(base64ToUint8Array(resource.data64))
    return { ...resource, identifier: resource.identifier.replace(/_mail_[^_]+$/, '_mail_ID'), data64: { ...body, createdAt: 0 } }
  }),
})

describe('sending from a conversation', () => {
  const group: Fixture[] = [{ from: 'alice', to: ['me'], cc: ['bob', 'carol'], at: start, subject: 'Trip', send: 'g1' }]

  for (const [what, mails, people] of [
    ['a reply', [chat[0]], ['alice']],
    ['a reply to a group', group, ['alice', 'bob', 'carol']],
  ] as Array<[string, Fixture[], string[]]>) {
    it(`publishes ${what} exactly as the usual composer does`, async () => {
      mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', () => new Promise(() => {}))
      setUp(mails)
      const label = people.length > 1 ? 'Reply all' : 'Reply'
      const view = renderFeed(opened(...people))
      fireEvent.click(screen.getByRole('button', { name: `Message in ${mails[0].subject}` }))
      const fromConversation = await writeAndSend(view.container, label)
      view.unmount()

      const { qortalRequestMock } = await import('../../../test/setup')
      qortalRequestMock.mockClear()
      localStorage.clear()
      const classic = render(
        wrap(<NewMessage inlineMode hideButton replyTo={bodies.get(rows[0].id)} replyAll={people.length > 1} setReplyTo={vi.fn()} setForwardInfo={vi.fn()} forwardInfo={null} ownedNames={OWN} />)
      )
      if (people.length > 1) await screen.findByText('carol')
      const fromClassic = await writeAndSend(classic.container, label)
      expect(comparable(fromConversation)).toEqual(comparable(fromClassic))
      expect(fromConversation.resources).toHaveLength(people.length)
    })
  }

  it('starts a new topic with everyone in the group, from the name used there', async () => {
    mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', () => new Promise(() => {}))
    setUp([{ ...group[0], to: ['shop'] }])
    const view = renderFeed(opened('alice', 'bob', 'carol'))
    fireEvent.click(screen.getByRole('button', { name: 'New topic' }))
    const request = await writeAndSend(view.container, 'Send Message', 'Hotels')
    const [body] = comparable(request).resources.map((r: any) => r.data64)
    expect(body).toMatchObject({ subject: 'Hotels', to: ['alice'], cc: ['bob', 'carol'], generalData: { threadV2: [] } })
    expect(request.resources.map((r: any) => r.name)).toEqual(['shop', 'shop', 'shop'])
    expect(request.resources).toHaveLength(3)
  })

  it('continues a topic only the user wrote in with a new mail, never a reply to themselves', async () => {
    mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', () => new Promise(() => {}))
    setUp([{ from: 'me', to: ['alice'], at: start, subject: 'Question', send: 'q' }])
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Question' }))
    const request = await writeAndSend(view.container, 'Send Message')
    expect(comparable(request).resources[0].data64).toMatchObject({ subject: 'Re: Question', to: ['alice'], cc: [] })
  })

  it('shows sent mail in the conversation and closes the composer', async () => {
    mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', (request: any) => request.resources.map((r: any) => ({ identifier: r.identifier })))
    setUp([chat[0]])
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Lunch' }))
    await writeAndSend(view.container, 'Reply')
    await waitFor(() => expect(getConversationState().sentNow).toHaveLength(1))
    expect(await screen.findByRole('button', { name: 'Message in Lunch' })).toBeTruthy()
  })

  it('answers a group from the name everyone can see, never the Bcc one', async () => {
    mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', () => new Promise(() => {}))
    // To me, Cc carol, Bcc shop: only the shop copy is decrypted.
    const copies = ['me', 'shop'].map(name => ({ user: 'alice', id: id(name, 'both'), createdAt: start }))
    const body = { id: copies[1].id, user: 'alice', isValid: true, subject: 'Plan', createdAt: start, version: 1, attachments: [], textContentV2: '<p>x</p>', to: ['me'], cc: ['carol'], recipient: 'shop', generalData: { threadV2: [] } }
    const index = createConversationIndexer().update({
      inboxRows: copies, sentRows: [], ownNames: new Set(OWN), bodyOf: r => (r.id === copies[1].id ? { status: 'loaded', message: body } : undefined),
    })
    act(() => setConversationState({ index, ready: true, sentStatus: 'ready' }))
    const view = renderFeed(opened('alice', 'carol'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Plan' }))
    const request = await writeAndSend(view.container, 'Reply all')
    expect(request.resources.map((r: any) => r.name)).toEqual(['me', 'me'])
    const plain = comparable(request).resources.map((r: any) => r.data64)
    expect(JSON.stringify([plain, request.resources.map((r: any) => r.identifier)])).not.toContain('shop')
    expect(plain[0].generalData.threadV2.at(-1).reference.identifier).toBe(copies[0].id)
  })

  it('keeps who still belongs in Cc with the draft, and looks them up again', async () => {
    mockQortalAction('PUBLISH_MULTIPLE_QDN_RESOURCES', () => new Promise(() => {}))
    const answer = (request: any) => ({ name: request.name, owner: `Q${request.name}owner` })
    mockQortalAction('GET_NAME_DATA', (request: any) => (request.name === 'carol' ? new Promise(() => {}) : answer(request)))
    setUp(group)
    const view = renderFeed(opened('alice', 'bob', 'carol'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await waitFor(() => {
      const node = view.container.querySelector('.ql-container')
      if (!node) throw new Error('no editor yet')
      return node as HTMLElement
    })
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'Typed early', 'user'))
    expect((screen.getByRole('button', { name: 'Reply all' }) as HTMLButtonElement).disabled).toBe(true)
    // Closed at once: the text is kept without waiting for the autosave.
    fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    const drafts = JSON.parse(localStorage.getItem(`qmail_compose_drafts_${address}`) || '{}')
    const [draft] = Object.values(drafts) as any[]
    expect(draft.value).toContain('Typed early')
    expect(draft.ccPending).toEqual(['bob', 'carol'])
    resetNameCache()
    mockQortalAction('GET_NAME_DATA', answer)
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    await waitFor(() => expect(view.container.querySelector('.ql-editor')?.textContent).toContain('Typed early'))
    const request = await writeAndSend(view.container, 'Reply all')
    expect(comparable(request).resources[0].data64).toMatchObject({ to: ['alice'], cc: ['bob', 'carol'] })
    expect(request.resources).toHaveLength(3)
  })

  it('keeps a Cc list the user changed, with no text, as they left it', async () => {
    const answer = (request: any) => ({ name: request.name, owner: `Q${request.name}owner` })
    mockQortalAction('GET_NAME_DATA', answer)
    setUp(group)
    const view = renderFeed(opened('alice', 'bob', 'carol'))
    const reply = () => fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    const storageKey = `qmail_compose_drafts_${address}`
    const stored = () => Object.entries(JSON.parse(localStorage.getItem(storageKey) || '{}')) as [string, any][]
    reply()
    const editor = await waitFor(() => {
      const node = view.container.querySelector('.ql-container')
      if (!node) throw new Error('no editor yet')
      return node as HTMLElement
    })
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'x', 'user'))
    close()
    // Dave was added, carol could not be looked up, and there is no text.
    const [key, draft] = stored()[0]
    const person = (name: string) => ({ name, publicKey: 'pk', address: `Q${name}owner` })
    localStorage.setItem(storageKey, JSON.stringify({ [key]: { ...draft, value: '', ccNames: [person('bob'), person('dave')], ccPending: ['carol'] } }))
    resetNameCache()
    mockQortalAction('GET_NAME_DATA', (request: any) => (request.name === 'carol' ? {} : answer(request)))
    reply()
    const field = await screen.findByRole('textbox', { name: 'Cc name' })
    await waitFor(() => expect(screen.getByText('dave')).toBeTruthy())
    await new Promise(resolve => setTimeout(resolve, 500))
    expect(stored()).toHaveLength(1)
    // Carol is added by hand and taken out again: she must not come back.
    resetNameCache()
    mockQortalAction('GET_NAME_DATA', answer)
    fireEvent.change(field, { target: { value: 'carol' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    const chip = await waitFor(() => {
      const icons = view.container.querySelectorAll('.MuiChip-deleteIcon')
      if (icons.length !== 3) throw new Error('not added yet')
      return icons[2]
    })
    fireEvent.click(chip)
    close()
    const [[, left]] = stored()
    expect(left.ccNames.map((name: any) => name.name)).toEqual(['bob', 'dave'])
    expect(left.ccPending).toBeUndefined()
  })

  it('asks before an archive takes the composer and its files away', async () => {
    setUp([chat[0]])
    const onArchive = vi.fn()
    const view = renderFeed(opened('alice'), { onArchive })
    fireEvent.click(screen.getByRole('button', { name: 'Message in Lunch' }))
    const input = await waitFor(() => {
      const node = view.container.querySelector('input[type=file]')
      if (!node) throw new Error('no composer yet')
      return node as HTMLInputElement
    })
    fireEvent.change(input, { target: { files: [new File(['x'], 'plan.txt', { type: 'text/plain' })] } })
    await screen.findByText(/plan\.txt/)
    fireEvent.click(screen.getAllByRole('button', { name: /More|actions/i })[0])
    fireEvent.click(await screen.findByRole('menuitem', { name: /Archive/ }))
    expect(onArchive).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Close anyway' }))
    await waitFor(() => expect(onArchive).toHaveBeenCalledTimes(1))
  })

  const typeInto = async (container: HTMLElement, text: string) => {
    const editor = await waitFor(() => {
      const node = container.querySelector('.ql-container')
      if (!node) throw new Error('no editor yet')
      return node as HTMLElement
    })
    act(() => void (Quill.find(editor) as Quill).insertText(0, text, 'user'))
  }
  const changeTo = async (value: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Edit recipients and sender' }))
    fireEvent.change(await screen.findByPlaceholderText(/^Type a name( or|$)/), { target: { value } })
  }

  it('keeps the text and Cc of a reopened new topic when To changes', async () => {
    setUp(group)
    const view = renderFeed(opened('alice', 'bob', 'carol'))
    fireEvent.click(screen.getByRole('button', { name: 'New topic' }))
    await typeInto(view.container, 'Hotel ideas')
    await waitFor(() => expect(screen.getByText('carol')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    fireEvent.click(screen.getByRole('button', { name: 'New topic' }))
    await waitFor(() => expect(view.container.querySelector('.ql-editor')?.textContent).toContain('Hotel ideas'))
    await changeTo('dave')
    await new Promise(resolve => setTimeout(resolve, 500))
    expect(view.container.querySelector('.ql-editor')?.textContent).toContain('Hotel ideas')
    expect(view.container.querySelectorAll('.MuiChip-deleteIcon')).toHaveLength(2)
  })

  it('asks before text without a recipient is lost', async () => {
    setUp([chat[0]])
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'New topic' }))
    await changeTo('')
    await typeInto(view.container, 'To whom')
    const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft', hidden: true }))
    close()
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(view.container.querySelector('.ql-editor')?.textContent).toContain('To whom')
    close()
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(view.container.querySelector('.ql-editor')).toBeNull())
  })

  it('asks before attached files are lost', async () => {
    setUp([chat[0]])
    const onClose = vi.fn()
    const view = renderFeed(opened('alice'), { onClose })
    fireEvent.click(screen.getByRole('button', { name: 'Message in Lunch' }))
    const input = await waitFor(() => {
      const node = view.container.querySelector('input[type=file]')
      if (!node) throw new Error('no composer yet')
      return node as HTMLInputElement
    })
    fireEvent.change(input, { target: { files: [new File(['x'], 'plan.txt', { type: 'text/plain' })] } })
    await screen.findByText(/plan\.txt/)
    fireEvent.click(screen.getByRole('button', { name: 'Close conversation' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Keep writing' }))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Close conversation', hidden: true }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close anyway' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('waits while it is not certain who the mail went to', () => {
    setUp([])
    const index = createConversationIndexer().update({
      inboxRows: [], sentRows: ['alice', 'bob'].map(name => ({ user: 'me', id: id(name, 'same'), createdAt: 1 })), ownNames: new Set(OWN), bodyOf: () => undefined,
    })
    act(() => setConversationState({ index }))
    renderFeed(opened('alice', 'bob'))
    expect(screen.getByRole('button', { name: 'New topic' }).getAttribute('aria-disabled')).toBe('true')
    expect((screen.getByRole('button', { name: 'Message' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('archiving topics', () => {
  const topics = () => within(screen.getByRole('group', { name: 'Topics' }))
  const names = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').map(chip => chip.textContent)
  const idsOf = (...sends: string[]) => sends.map(send => ({ id: rows.find(row => row.id.endsWith(`_${send}`))!.id }))

  it('archives a topic whole, the own mail in it too, and Undo brings it back', async () => {
    setUp(chat)
    const { props } = renderFeed(opened('alice'))
    expect(screen.queryByRole('button', { name: /^Archive topic/ })).toBeNull()
    fireEvent.click(topics().getByRole('button', { name: /^Lunch/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Archive topic: Lunch' }))
    expect(props.onArchive.mock.calls).toEqual([[idsOf('first', 'second')]])
    act(() => setUp(chat, ['first', 'second']))
    expect(bubbles()).toHaveLength(1)
    expect(names('Topics')).toEqual(['New topic', 'All · 1', 'Trip · 1', 'Archived · 2'])
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(props.onUnarchive.mock.calls).toEqual([[idsOf('first', 'second')]])
  })

  it('archives from the menu of a topic', async () => {
    setUp(chat)
    const { props } = renderFeed(opened('alice'))
    fireEvent.contextMenu(topics().getByRole('button', { name: /^Trip/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive topic' }))
    expect(props.onArchive.mock.calls).toEqual([[idsOf('third')]])
  })

  it('shows the archived topics apart, marks nothing read there, and moves them back', () => {
    setUp(chat, ['first', 'second'])
    const { props } = renderFeed(opened('alice'))
    props.onMarkRead.mockClear()
    fireEvent.click(topics().getByRole('button', { name: 'Archived · 2' }))
    expect(names('Archived topics')).toEqual(['Back to topics', 'All · 2', 'Lunch · 2'])
    expect(bubbles()).toHaveLength(2)
    expect(props.onMarkRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Message/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Move topic back' }))
    expect(props.onUnarchive.mock.calls).toEqual([[idsOf('first', 'second')]])
    // The archive is empty now: the topics show again.
    act(() => setUp(chat))
    expect(names('Topics')).toEqual(['New topic', 'All · 3', 'Trip · 1', 'Lunch · 2'])
  })

  it('takes mail of the topic along that is decrypted later, but no newer mail', () => {
    const mails: Fixture[] = [{ ...chat[0], at: start - DAY, send: 'old', locked: true }, chat[0], chat[2]]
    setUp(mails)
    const { props } = renderFeed(opened('alice'))
    fireEvent.click(topics().getByRole('button', { name: /^Lunch/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Archive topic: Lunch' }))
    const later: Fixture = { ...chat[0], at: Date.now() + DAY, send: 'new' }
    act(() => {
      setUp([{ ...mails[0], locked: false }, chat[0], chat[2], later], ['first'])
      applyMoves(OWN, { archive: props.onArchive, unarchive: props.onUnarchive })
    })
    expect(props.onArchive.mock.calls).toEqual([[idsOf('first')], [idsOf('old')]])
  })

  it('offers the archive when everything in the conversation went there', async () => {
    setUp([chat[0]])
    renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Archive topic: Lunch' }))
    act(() => setUp([chat[0]], ['first']))
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show archived' }))
    expect(bubbles()).toHaveLength(1)
  })

  it('lists archived conversations apart, and opens their archive', () => {
    setUp(chat, ['bobs'])
    const props = listProps()
    const Shown = () => {
      const [on, setOn] = useState(false)
      return <ConversationList {...props} showArchive={on} onShowArchive={setOn} />
    }
    render(wrap(<Shown />))
    const list = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('button')
    expect(list('Conversations')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Archived · 1' }))
    const [bob] = list('Archived conversations')
    fireEvent.click(bob)
    expect(props.onOpen.mock.calls[0]).toMatchObject([{ participants: ['bob'] }, true])
    fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))
    expect(list('Conversations')).toHaveLength(1)
  })
})

describe('pinned topics', () => {
  const chips = () => within(screen.getByRole('group', { name: 'Topics' })).getAllByRole('button').map(node => (node.textContent || '').replace(/^Pinned/, '* '))
  const stored = () => localStorage.getItem(`qmail_pinned_topics_${address}`)

  it('go to the front, stay there with newer mail elsewhere, and can be let go', async () => {
    setUp(chat)
    const { unmount } = renderFeed(opened('alice'))
    expect(chips().slice(2)).toEqual(['Trip · 1', 'Lunch · 2'])
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Lunch · 2' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin topic' }))
    expect(chips().slice(2)).toEqual(['* Lunch · 2', 'Trip · 1'])
    // The names of topics are not written down.
    expect(stored()).toBe('[["me|second","alice|first"]]')
    unmount()
    setUp([...chat, { from: 'alice', to: ['me'], at: start + 2 * DAY, subject: 'Trip', send: 'fourth' }])
    renderFeed(opened('alice'))
    expect(chips().slice(2)).toEqual(['* Lunch · 2', 'Trip · 2'])
    fireEvent.click(screen.getByRole('button', { name: /Lunch · 2/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Pin topic', pressed: true }))
    expect(chips().slice(2)).toEqual(['Trip · 2', 'Lunch · 2'])
    expect(stored()).toBeNull()
  })

  it('has the topic pinned last first', () => {
    setUp(chat)
    renderFeed(opened('alice'))
    for (const name of ['Trip · 1', 'Lunch · 2']) {
      fireEvent.click(screen.getByRole('button', { name }))
      fireEvent.click(screen.getByRole('button', { name: 'Pin topic' }))
    }
    expect(chips().slice(2)).toEqual(['* Lunch · 2', '* Trip · 1'])
  })

  it('keeps the pin while the topic is in the archive', () => {
    localStorage.setItem(`qmail_pinned_topics_${address}`, '[["me|second","alice|first"]]')
    setUp(chat, ['first', 'second'])
    renderFeed(opened('alice'))
    expect(chips().slice(2)).toEqual(['Trip · 1', 'Archived · 2'])
    expect(screen.queryByRole('button', { name: 'Pin topic' })).toBeNull()
    act(() => setUp(chat))
    expect(chips().slice(2)).toEqual(['* Lunch · 2', 'Trip · 1'])
  })

  it('finds a pinned topic that is further back than what is loaded', async () => {
    const old: Fixture = { from: 'alice', to: ['me'], at: start - DAY, subject: 'Old plan', send: 'old', html: '<p>The old plan</p>' }
    const many = Array.from({ length: 40 }, (_, i): Fixture => ({ from: 'alice', to: ['me'], at: start + i, subject: 'Lunch', send: `m${i}` }))
    localStorage.setItem(`qmail_pinned_topics_${address}`, '[["alice|old"]]')
    setUp([{ ...old, locked: true }, ...many])
    renderFeed(opened('alice'))
    await waitFor(() => expect(JSON.stringify([fetchedUrls(), qortalCalls()])).toContain('_mail_old'))
    act(() => setUp([old, ...many]))
    expect(chips().slice(2)).toEqual(['* Old plan · 1', 'Lunch · 40'])
    expect(screen.queryByText('The old plan')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Old plan/ }))
    expect(bubbles()).toHaveLength(1)
    expect(screen.getByText('The old plan')).toBeTruthy()
  })

  it('says when a topic further back may have newer mail, and looks for it', () => {
    const lunch = (at: number, send: string, locked = false): Fixture => ({ from: 'alice', to: ['me'], at: start + at, subject: 'Lunch', send, locked })
    const many = Array.from({ length: 40 }, (_, i): Fixture => ({ from: 'alice', to: ['me'], at: start + 100 + i, subject: 'Trip', send: `m${i}` }))
    localStorage.setItem(`qmail_pinned_topics_${address}`, '[["alice|one"]]')
    setUp([lunch(1, 'one'), lunch(2, 'two', true), ...many])
    renderFeed(opened('alice'))
    expect(screen.queryByText(/may have newer messages/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Lunch/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Look for them' }))
    act(() => setUp([lunch(1, 'one'), lunch(2, 'two'), ...many]))
    expect(bubbles()).toHaveLength(2)
    expect(screen.queryByText(/may have newer messages/)).toBeNull()
  })

  it('stays on a topic that turns out to be another one, and can always be unpinned', () => {
    const mails: Fixture[] = [
      { from: 'alice', to: ['me'], at: start, subject: 'Budget', send: 'b1', locked: true },
      { from: 'alice', to: ['me'], at: start + 1, subject: 'New figures', send: 'b2', reply: 'b1' },
      { from: 'alice', to: ['me'], at: start + 2, subject: 'Trip', send: 't1' },
    ]
    setUp(mails)
    renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'New figures · 1+' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pin topic' }))
    act(() => setUp(mails.map(m => ({ ...m, locked: false }))))
    expect(screen.getByRole('button', { name: /Budget · 2/, pressed: true })).toBeTruthy()
    expect(bubbles()).toHaveLength(2)
    act(() => setUp(mails.map(m => ({ ...m, locked: false })), ['t1']))
    expect(chips()).toContain('* Budget · 2')
    fireEvent.click(screen.getByRole('button', { name: 'Pin topic', pressed: true }))
    expect(stored()).toBeNull()
  })

  it('has messages to show once the newest ones were all archived', () => {
    const many = Array.from({ length: 70 }, (_, i): Fixture => ({ from: 'alice', to: ['me'], at: start + i, subject: i < 35 ? 'Early' : 'Late', send: `m${i}` }))
    setUp(many)
    renderFeed(opened('alice'))
    act(() => setUp(many, many.slice(35).map(m => m.send)))
    expect(bubbles()).toHaveLength(30)
  })
})

describe('sliding the topics', () => {
  it('follows the mouse, and the click at the end picks nothing', () => {
    setUp(chat)
    renderFeed(opened('alice'))
    const bar = screen.getByRole('group', { name: 'Topics' })
    Object.defineProperties(bar, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } })
    const trip = screen.getByRole('button', { name: 'Trip · 1' })
    // jsdom has no PointerEvent of its own.
    const pointer = (type: string, clientX: number, buttons: number, pointerType = 'mouse') =>
      fireEvent(trip, Object.assign(new MouseEvent(type, { bubbles: true, clientX, buttons, button: 0 }), { pointerId: 1, pointerType }))
    pointer('pointerdown', 200, 1)
    pointer('pointermove', 198, 1)
    expect(bar.scrollLeft).toBe(0)
    pointer('pointerup', 198, 0)
    fireEvent.click(trip)
    expect(trip.getAttribute('aria-pressed')).toBe('true')

    const all = screen.getByRole('button', { name: 'All · 3' })
    pointer('pointerdown', 200, 1)
    pointer('pointermove', 120, 1)
    expect(bar.scrollLeft).toBe(80)
    expect(bar.hasAttribute('data-sliding')).toBe(true)
    pointer('pointerup', 120, 0)
    fireEvent.click(all)
    expect(bar.hasAttribute('data-sliding')).toBe(false)
    expect(all.getAttribute('aria-pressed')).toBe('false')
    // Only that one click.
    fireEvent.click(all)
    expect(all.getAttribute('aria-pressed')).toBe('true')

    // A finger scrolls the row by itself.
    const left = bar.scrollLeft
    pointer('pointerdown', 200, 1, 'touch')
    pointer('pointermove', 100, 1, 'touch')
    expect(bar.scrollLeft).toBe(left)
  })
})

describe('moves that take a while', () => {
  const locked: Fixture = { ...chat[0], at: start - DAY, send: 'old', locked: true }
  const idOf = (send: string) => ({ id: rows.find(row => row.id.endsWith(`_${send}`))!.id })
  const mover = () => ({ archive: vi.fn(), unarchive: vi.fn() })
  const archiveLunch = (props: ReturnType<typeof feedProps>) => {
    fireEvent.click(within(screen.getByRole('group', { name: 'Topics' })).getByRole('button', { name: /^Lunch/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Archive topic: Lunch' }))
    expect(props.onArchive).toHaveBeenCalledTimes(1)
  }

  it('goes on after the conversation was closed', () => {
    setUp([locked, chat[0], chat[2]])
    const view = renderFeed(opened('alice'))
    archiveLunch(view.props)
    view.unmount()
    setUp([{ ...locked, locked: false }, chat[0], chat[2]], ['first'])
    const later = mover()
    applyMoves(OWN, later)
    expect(later.archive.mock.calls).toEqual([[[idOf('old')]]])
    expect(getConversationState().moves.size).toBe(0)
  })

  it('leaves alone what the user moved back meanwhile', () => {
    setUp([locked, chat[0], chat[2]])
    const { props } = renderFeed(opened('alice'))
    archiveLunch(props)
    act(() => setUp([locked, chat[0], chat[2]], []))
    const later = mover()
    applyMoves(OWN, later)
    expect(later.archive).not.toHaveBeenCalled()
    expect(getConversationState().moves.size).toBe(1)
  })

  it('takes the own mail along that loads later, with one entry each', () => {
    const own: Fixture = { from: 'me', to: ['alice'], at: start + 60_000, subject: 'Re: Lunch', send: 'second' }
    setUp([chat[0]], [], { sentStatus: 'loading' })
    const { props } = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Archive topic: Lunch' }))
    expect(props.onArchive).toHaveBeenCalledTimes(1)
    act(() => setUp([chat[0]], ['first'], { sentStatus: 'loading' }))
    applyMoves(OWN, mover())
    act(() => setUp([chat[0], own], ['first']))
    const later = mover()
    act(() => applyMoves(OWN, later))
    expect(later.archive.mock.calls).toEqual([[[idOf('second')]]])
  })

  it('stays on the topics once the archive ran empty, with the composer open', async () => {
    setUp(chat, ['first', 'second'])
    renderFeed({ ...opened('alice'), archived: true })
    fireEvent.click(screen.getByRole('button', { name: 'Move topic back' }))
    act(() => setUp(chat))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reply in Trip' })).toBeTruthy())
    act(() => setUp(chat, ['first']))
    expect(screen.getByRole('region', { name: 'Reply in Trip' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Topics' })).toBeTruthy()
  })

  it('never mixes the archive of one conversation with the topics of another', () => {
    const group: Fixture = { from: 'alice', to: ['me'], cc: ['bob'], at: start + 2 * DAY, subject: 'Party', send: 'party', locked: true }
    setUp([chat[0], group])
    const open: OpenConversation = { ...opened('alice'), message: { user: 'alice', id: rows[1].id } }
    expect(resolveOpen(open, getConversationState().index)?.participants).toEqual(['alice'])
    setUp([chat[0], { ...group, locked: false }], ['party'])
    expect(resolveOpen(open, getConversationState().index)?.participants).toEqual(['alice'])
    expect(resolveArchived(open, getConversationState().index)).toBeNull()
  })
})

describe('the slim composer', () => {
  const editorOf = (container: HTMLElement) =>
    waitFor(() => {
      const node = container.querySelector('.ql-container')
      if (!node) throw new Error('no editor yet')
      return node as HTMLElement
    })
  const toolbar = (container: HTMLElement) => container.querySelector<HTMLElement>('.qmail-toolbar')!

  it('keeps formatting behind Aa', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    await editorOf(view.container)
    expect(toolbar(view.container).hidden).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Formatting' }))
    expect(toolbar(view.container).hidden).toBe(false)
  })

  it('opens with formatting from Aa, and with the file picker from the paperclip', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Formatting' }))
    await editorOf(view.container)
    expect(toolbar(view.container).hidden).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Attach files' }))
    await editorOf(view.container)
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1))
    picker.mockRestore()
  })

  it('moves to another topic from its own menu and keeps the text as a draft', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'About the trip', 'user'))
    fireEvent.click(screen.getByRole('button', { name: 'Trip. Write in another topic' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Lunch' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reply in Lunch' })).toBeTruthy())
    expect(view.container.querySelector('.ql-editor')?.textContent).toBe('')
    expect(localStorage.getItem(`qmail_compose_drafts_${address}`)).toContain('About the trip')
  })

  it('goes on with a draft where it ended, also after newer mail arrived in the topic', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    let editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'Hello wor', 'user'))
    fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    act(() => setUp([...chat, { from: 'alice', to: ['me'], at: start + 2 * DAY, subject: 'Re: Trip', send: 'fourth' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    editor = await editorOf(view.container)
    await waitFor(() => expect(editor.textContent).toContain('Hello wor'))
    await waitFor(() => expect((Quill.find(editor) as Quill).getSelection()?.index).toBe(9))
    // An answer to one message in particular starts empty.
    fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
    fireEvent.click(screen.getAllByRole('button', { name: /^Reply/ }).at(-1)!)
    editor = await editorOf(view.container)
    expect(editor.textContent).not.toContain('Hello wor')
  })

  it('sends nothing while there is nothing to send', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    fireEvent.keyDown(editor.querySelector('.ql-editor')!, { key: 'Enter', ctrlKey: true })
    await act(async () => void (await new Promise(resolve => setTimeout(resolve, 50))))
    expect(qortalCalls('PUBLISH_MULTIPLE_QDN_RESOURCES')).toEqual([])
  })

  it('shows Send while a phone keyboard still composes the first word', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const root = (await editorOf(view.container)).querySelector<HTMLElement>('.ql-editor')!
    fireEvent.compositionStart(root)
    root.querySelector('p')!.textContent = 'Okay'
    fireEvent(root, new InputEvent('input', { bubbles: true, isComposing: true }))
    expect(view.container.querySelector('[data-filled]')).toBeTruthy()
  })

  it('asks before text is lost that the browser has no room for', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'Before', 'user'))
    await waitFor(() => expect(localStorage.getItem(`qmail_compose_drafts_${address}`)).toContain('Before'))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      act(() => void (Quill.find(editor) as Quill).insertText(6, ' and a long story', 'user'))
      fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft' }))
      expect(await screen.findByText('Close without keeping this message?')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
      expect(editor.textContent).toContain('Before and a long story')
      fireEvent.click(screen.getByRole('button', { name: 'Close and keep the draft', hidden: true }))
      fireEvent.click(await screen.findByRole('button', { name: 'Close anyway' }))
      await waitFor(() => expect(view.container.querySelector('.ql-container')).toBeNull())
    } finally {
      full.mockRestore()
    }
    expect(localStorage.getItem(`qmail_compose_drafts_${address}`)).toContain('Before')
  })

  it('ignores the topic that is ticked already', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'Half a sentence', 'user'))
    fireEvent.click(screen.getByRole('button', { name: 'Trip. Write in another topic' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Trip' }))
    expect(view.container.querySelector('.ql-editor')?.textContent).toBe('Half a sentence')
  })

  it('keeps a pasted picture when another topic is picked above', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertEmbed(0, 'image', 'data:image/png;base64,AAAA', 'user'))
    fireEvent.click(within(screen.getByRole('group', { name: 'Topics' })).getByRole('button', { name: /^Lunch/ }))
    expect(screen.getByRole('region', { name: 'Reply in Trip' })).toBeTruthy()
    expect(view.container.querySelector('.ql-editor img')).toBeTruthy()
  })

  it('goes full screen and back with the text and the cursor in place', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    const editor = await editorOf(view.container)
    const quill = Quill.find(editor) as Quill
    act(() => {
      quill.insertText(0, 'A longer story', 'user')
      quill.setSelection(8, 0)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Write in full screen' }))
    const root = view.container.querySelector<HTMLElement>('.ql-editor')!
    expect(quill.root).toBe(root)
    expect([root.textContent, quill.getSelection()?.index]).toEqual(['A longer story', 8])
    fireEvent.keyDown(root, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Write in full screen' })).toBeTruthy()
    expect([root.textContent, quill.getSelection()?.index]).toEqual(['A longer story', 8])
  })

  it('follows the topic picked above only while it is empty', async () => {
    setUp(chat)
    const view = renderFeed(opened('alice'))
    const pick = (name: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: 'Topics' })).getByRole('button', { name }))
    fireEvent.click(screen.getByRole('button', { name: 'Message in Trip' }))
    await editorOf(view.container)
    pick(/^Lunch/)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reply in Lunch' })).toBeTruthy())
    const editor = await editorOf(view.container)
    act(() => void (Quill.find(editor) as Quill).insertText(0, 'Yes', 'user'))
    pick(/^Trip/)
    expect(screen.getByRole('region', { name: 'Reply in Lunch' })).toBeTruthy()
    expect(view.container.querySelector('.ql-editor')?.textContent).toBe('Yes')
  })
})
