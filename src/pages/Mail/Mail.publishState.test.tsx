import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { MemoryRouter } from 'react-router-dom'
import { fetchedUrls, fetchMock, mockQortalAction, qortalCalls } from '../../test/setup'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { AppShellContext, type AppShellContextValue, type MailSyncState } from '../../app-shell/AppShellContext'
import { useMailLocalState } from '../../hooks/useMailLocalState'
import authReducer, { addUser } from '../../state/features/authSlice'
import blogReducer from '../../state/features/blogSlice'
import globalReducer from '../../state/features/globalSlice'
import mailReducer, { archiveIds, markRead, markUnread, unarchiveIds } from '../../state/features/mailSlice'
import notificationsReducer from '../../state/features/notificationsSlice'
import { resetSearchCache } from '../../utils/qdnSearch'
import { readMailFooter, writeMailFooter } from '../../utils/mailFooter'
import { objectToBase64 } from '../../utils/toBase64'
import { Mail } from './Mail'

const ADDRESS = 'QBob'
const STATE_SEARCH = 'identifier=qmail_state_v1'
const footer = (text: string) => ({ default: text, byName: {}, inReplies: true })

/** What is on QDN: the state document and when it was published. */
let remote: { doc: any; at: number } | null = null
let searchFails = false

const isStateSearch = (url: string) => url.includes(STATE_SEARCH)
const stateSearches = () => fetchedUrls().filter(isStateSearch).length
const stateFetches = () =>
  qortalCalls('FETCH_QDN_RESOURCE').filter((request) => request.identifier === 'qmail_state_v1').length

function LocalState() {
  useMailLocalState(ADDRESS)
  return null
}

async function openMail() {
  resetSearchCache()
  searchFails = false
  fetchMock.mockImplementation(async (input: any) => {
    const url = String(input)
    if (isStateSearch(url)) {
      if (searchFails) return new Response('busy', { status: 500 })
      return new Response(
        JSON.stringify(remote ? [{ name: 'bob', identifier: 'qmail_state_v1', created: 1, updated: remote.at }] : [])
      )
    }
    return new Response('[]')
  })
  mockQortalAction('GET_QDN_RESOURCE_STATUS', { status: 'READY' })
  mockQortalAction('FETCH_QDN_RESOURCE', () => objectToBase64(remote!.doc))
  mockQortalAction('DECRYPT_DATA', (request: any) => request.encryptedData)
  mockQortalAction('GET_ACCOUNT_DATA', { publicKey: 'key' })
  mockQortalAction('PUBLISH_QDN_RESOURCE', (request: any) => {
    const at = (remote?.at || 0) + 100
    remote = { doc: JSON.parse(decodeURIComponent(escape(atob(request.data64)))), at }
    return { timestamp: at, signature: 'sig' }
  })

  const store = configureStore({
    reducer: {
      notifications: notificationsReducer,
      auth: authReducer,
      global: globalReducer,
      blog: blogReducer,
      mail: mailReducer,
    },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false }),
  })
  store.dispatch(addUser({ address: ADDRESS, name: 'bob', publicKey: 'key', names: [{ name: 'bob' }] } as any))
  const sync: { current: MailSyncState | null } = { current: null }
  const registerMailSync = (next: MailSyncState | null) => {
    sync.current = next
  }
  const shell = {
    user: { address: ADDRESS, name: 'bob', names: [{ name: 'bob' }] },
    userAvatar: '',
    setActiveName: vi.fn(),
    authenticate: vi.fn(async () => {}),
    mailSync: null,
    registerMailSync,
    controller: {},
    state: { settings: { textSize: 'medium' } },
  } as unknown as AppShellContextValue
  const view = render(
    <Provider store={store}>
      <MemoryRouter>
        <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
          <AppShellContext.Provider value={shell}>
            <LocalState />
            <Mail isFromTo={false} />
          </AppShellContext.Provider>
        </HubThemeProvider>
      </MemoryRouter>
    </Provider>
  )
  await waitFor(() => expect(sync.current).not.toBeNull())
  const publish = () => act(async () => sync.current!.publishMailState())
  return { store, sync, publish, ...view }
}

const morning = () => ({
  version: 1,
  messages: { m1: { read: true } },
  archived: { x: { at: 10 } },
  settings: { watchedAliases: ['sales', 'old'], aliasReplyLinks: {}, footer: footer('Morning') },
})

/** Opens the page with the morning document loaded. */
async function openWithMorningState() {
  remote = { doc: morning(), at: 1_000 }
  const mail = await openMail()
  await waitFor(() => expect(mail.store.getState().mail.readState.m1).toBeGreaterThan(0))
  return mail
}

describe('publishing the mail state', () => {
  it('merges what another device published since this one loaded it', async () => {
    const { store, publish } = await openWithMorningState()
    remote = {
      doc: {
        ...morning(),
        messages: { m1: { read: true }, m2: { read: true }, m3: { read: true } },
        archived: { x: { at: 10 }, y: { at: 20 } },
        settings: { watchedAliases: ['sales', 'old', 'new'], aliasReplyLinks: {}, footer: footer('Noon') },
      },
      at: 2_000,
    }
    // This device's own decisions since the morning.
    act(() => {
      store.dispatch(unarchiveIds({ ids: ['x'] }))
      store.dispatch(markUnread({ ids: ['m2'] }))
    })
    await publish()

    expect(qortalCalls('PUBLISH_QDN_RESOURCE')).toHaveLength(1)
    const doc = remote.doc
    expect(doc.messages.m3).toMatchObject({ read: true })
    expect(doc.archived).toEqual({ y: { at: 20 } })
    expect(doc.settings.watchedAliases).toEqual(['sales', 'old', 'new'])
    expect(doc.settings.footer.default).toBe('Noon')
    // And on this device: the news is there, its own decisions stand.
    expect(store.getState().mail.archived).toEqual({ y: { at: 20 } })
    expect(store.getState().mail.readState.m2).toBe(0)
    expect(store.getState().mail.readState.m3).toBeGreaterThan(0)
    expect(readMailFooter(ADDRESS).default).toBe('Noon')
  })

  it('keeps a footer changed on this device', async () => {
    const { publish } = await openWithMorningState()
    remote = { doc: { ...morning(), settings: { ...morning().settings, footer: footer('Noon') } }, at: 2_000 }
    writeMailFooter(ADDRESS, footer('Mine'))
    await publish()
    expect(remote.doc.settings.footer.default).toBe('Mine')
    expect(readMailFooter(ADDRESS).default).toBe('Mine')
  })

  it('costs one search and no download when nothing newer was published', async () => {
    const { store, publish } = await openWithMorningState()
    const searches = stateSearches()
    const fetches = stateFetches()
    act(() => {
      store.dispatch(archiveIds({ ids: ['z'], at: 30 }))
    })
    await publish()
    // The second publish follows this device's own first one.
    await publish()
    expect(qortalCalls('PUBLISH_QDN_RESOURCE')).toHaveLength(2)
    expect(stateSearches()).toBe(searches + 2)
    expect(stateFetches()).toBe(fetches)
    expect(Object.keys(remote!.doc.archived).sort()).toEqual(['x', 'z'])
  })

  it('publishes the read marks of alias mail, which is in no loaded inbox', async () => {
    const { store, sync, publish } = await openWithMorningState()
    await waitFor(() => expect(sync.current!.hasPendingChanges).toBe(false))
    act(() => {
      store.dispatch(markRead({ ids: ['_mail_qortal_qmail_sales_mail_1'] }))
      store.dispatch(markUnread({ ids: ['_mail_qortal_qmail_sales_mail_2'] }))
    })
    expect(sync.current!.hasPendingChanges).toBe(true)
    await publish()
    expect(remote!.doc.messages['_mail_qortal_qmail_sales_mail_1']).toMatchObject({ read: true })
    expect(remote!.doc.messages['_mail_qortal_qmail_sales_mail_2']).toBeUndefined()
    expect(sync.current!.hasPendingChanges).toBe(false)
  })

  it('keeps a published alias removal when another device publishes its older copy', async () => {
    const { publish, getByRole, findByRole, findByPlaceholderText } = await openWithMorningState()
    const storedAliases = () => JSON.parse(localStorage.getItem(`qmail_watched_aliases_${ADDRESS}`)!)
    const storedLinks = () => JSON.parse(localStorage.getItem(`qmail_alias_reply_links_${ADDRESS}`)!)
    const staleCopy = () => {
      remote = {
        doc: { ...morning(), settings: { ...morning().settings, aliasReplyLinks: { old: 'reply' } } },
        at: remote!.at + 1_000,
      }
    }
    fireEvent.click(getByRole('button', { name: 'Open mailboxes menu' }))
    fireEvent.click(await findByRole('button', { name: 'Aliases' }))
    fireEvent.click(await findByRole('button', { name: 'Remove alias old' }))
    await publish()
    expect(remote!.doc.settings.watchedAliases).toEqual(['sales'])

    staleCopy()
    await publish()
    expect(remote!.doc.settings.watchedAliases).toEqual(['sales'])
    expect(remote!.doc.settings.aliasReplyLinks).toEqual({})
    expect(storedAliases()).toEqual(['sales'])
    expect(storedLinks()).toEqual({})

    // Added again, it is an alias like any other: the other device's link for it counts.
    const input = await findByPlaceholderText('Add alias')
    fireEvent.change(input, { target: { value: 'old' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    staleCopy()
    await publish()
    expect(remote!.doc.settings.watchedAliases).toEqual(['sales', 'old'])
    expect(remote!.doc.settings.aliasReplyLinks).toEqual({ old: 'reply' })
    expect(storedLinks()).toEqual({ old: 'reply' })
  })

  it('asks before replacing the published state when the search fails', async () => {
    const { sync, findByRole } = await openWithMorningState()
    searchFails = true
    let done: Promise<void> | undefined
    act(() => {
      done = sync.current!.publishMailState()
    })
    const cancel = await findByRole('button', { name: 'Cancel' })
    expect(document.body.textContent).toContain('Replace your published Q-Mail state?')
    await act(async () => {
      cancel.click()
      await done
    })
    expect(qortalCalls('PUBLISH_QDN_RESOURCE')).toHaveLength(0)
  })
})
