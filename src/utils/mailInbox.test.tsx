import { beforeEach, describe, expect, it } from 'vitest'
import { act, render } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { fetchedUrls, mockFetchRoute, mockQortalAction, qortalCalls } from '../test/setup'
import blogReducer from '../state/features/blogSlice'
import globalReducer from '../state/features/globalSlice'
import mailReducer, { addToHashMapMail, upsertMessages } from '../state/features/mailSlice'
import { useFetchMail } from '../hooks/useFetchMail'
import { resetSearchCache, searchResources } from './qdnSearch'
import { fetchThreadPage, resetThreadDataCache } from '../pages/Mail/threadData'
import {
  fetchInboxMessagesForOwnedName,
  fetchRecentInboxMessagesForOwnedName,
  fetchRecentInboxMessagesForSavedAlias,
  getOwnedNameInboxQueries,
  hasGroupThreadActivity,
  hasInboxMailActivityForOwnedName,
  hasSentMailActivityForOwnedName,
  ownedNamesWithRecentMail,
  mergeNewRows,
  withoutDeletedRows,
} from './mailInbox'

const ADDRESS = 'QAliceAddressXYZ123'
const SUFFIX = ADDRESS.slice(-6)
const SEARCH = '/arbitrary/resources/search?'

const inboxRow = (id: string, from = 'bob', created = 1000) => ({
  identifier: `_mail_qortal_qmail_alice_${SUFFIX}_mail_${id}`,
  name: from,
  created,
})

function makeStore() {
  return configureStore({
    reducer: { blog: blogReducer, global: globalReducer, mail: mailReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  })
}

let api: ReturnType<typeof useFetchMail> | null = null
function Harness() {
  api = useFetchMail()
  return null
}

describe('first load for one name', () => {
  beforeEach(() => {
    resetSearchCache()
    api = null
    mockQortalAction('GET_QDN_RESOURCE_URL', 'http://avatar')
  })

  it('costs 4 searches with mail on the name (I1, I4, I5, I12) and 0 when it repeats within the TTL', async () => {
    // Order matters: the first matching route answers.
    mockFetchRoute(/service=DOCUMENT_PRIVATE/, [{ identifier: 'qmail_state_v1', name: 'alice' }])
    mockFetchRoute(/name=alice.*query=_mail_qortal_qmail_/, [
      { identifier: `_mail_qortal_qmail_carol_${SUFFIX}_mail_s1`, name: 'alice' },
    ])
    mockFetchRoute(new RegExp(`query=qortal_qmail_alice_${SUFFIX}_mail_`), [
      inboxRow('m1', 'bob', 3000),
      inboxRow('m2', 'bob', 2000),
      inboxRow('m3', 'dave', 1000),
    ])
    mockFetchRoute(SEARCH, [])

    const store = makeStore()
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    )

    // What Mail.tsx does for one name, 0 aliases, 0 groups: the index fetch, the
    // two sidebar probes (started together) and the state-document existence check.
    await act(async () => {
      await Promise.all([
        api!.getAllMailMessages('alice', ADDRESS),
        Promise.all([
          hasInboxMailActivityForOwnedName('alice', ADDRESS, { isPrimary: true }),
          hasSentMailActivityForOwnedName('alice'),
        ]),
        searchResources({
          mode: 'ALL',
          service: 'DOCUMENT_PRIVATE',
          identifier: 'qmail_state_v1',
          name: 'alice',
          exactmatchnames: 'true',
          limit: '1',
          includemetadata: 'false',
          reverse: 'true',
          excludeblocked: 'true',
        }),
      ])
    })

    // The primary name's inbox probe is page 1 of the index fetch: one search, not two.
    expect(fetchedUrls(SEARCH)).toHaveLength(3)
    expect(store.getState().mail.mailMessages.map((m: any) => m.id)).toEqual([
      `_mail_qortal_qmail_alice_${SUFFIX}_mail_m1`,
      `_mail_qortal_qmail_alice_${SUFFIX}_mail_m2`,
      `_mail_qortal_qmail_alice_${SUFFIX}_mail_m3`,
    ])
    // Avatars are not fetched by the inbox load at all any more: rows resolve
    // them lazily through src/utils/avatarCache.ts when they become visible.
    expect(qortalCalls('GET_QDN_RESOURCE_URL')).toEqual([])

    // Switching away and back within the TTL (Bugs #9): served from the cache.
    await act(async () => {
      await api!.getAllMailMessages('alice', ADDRESS)
      await hasInboxMailActivityForOwnedName('alice', ADDRESS, { isPrimary: true })
    })
    expect(fetchedUrls(SEARCH)).toHaveLength(3)
  })

  it('costs 5 searches when the name has no mail (the by-address probe is the index page; alias and both sent probes miss)', async () => {
    mockFetchRoute(SEARCH, [])
    const store = makeStore()
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    )
    await act(async () => {
      await Promise.all([
        api!.getAllMailMessages('alice', ADDRESS),
        hasInboxMailActivityForOwnedName('alice', ADDRESS, { isPrimary: true }),
        hasSentMailActivityForOwnedName('alice'),
        searchResources({ service: 'DOCUMENT_PRIVATE', identifier: 'qmail_state_v1', name: 'alice', limit: '1' }),
      ])
    })
    expect(fetchedUrls(SEARCH)).toHaveLength(5)
  })
})

describe('new-mail poll', () => {
  beforeEach(() => {
    resetSearchCache()
    api = null
  })

  it('checkNewMessages adds every unknown row, even when the newest known is not in the page (Bugs #20)', async () => {
    const store = makeStore()
    store.dispatch(upsertMessages([{ id: `_mail_qortal_qmail_alice_${SUFFIX}_mail_m2`, user: 'bob', createdAt: 2000 }]))
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    )
    mockFetchRoute(SEARCH, [inboxRow('m4', 'bob', 4000), inboxRow('m3', 'bob', 3000), inboxRow('m1', 'bob', 1000)])
    let added = 0
    await act(async () => {
      added = await api!.checkNewMessages('alice', ADDRESS)
    })
    expect(added).toBe(3)
    expect(store.getState().mail.mailMessages.map((m: any) => m.id.slice(-2)).sort()).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(fetchedUrls(SEARCH)).toHaveLength(1)

    // The poll never uses the cache: a second tick fetches again and finds nothing new.
    await act(async () => {
      added = await api!.checkNewMessages('alice', ADDRESS)
    })
    expect(added).toBe(0)
    expect(fetchedUrls(SEARCH)).toHaveLength(2)
  })

  it('fetchRecentInboxMessagesForOwnedName runs both owned-name queries and keeps only matching identifiers', async () => {
    const queries = getOwnedNameInboxQueries('alice', ADDRESS)
    expect(queries.map((q) => q.query)).toEqual([`qortal_qmail_alice_${SUFFIX}_mail_`, 'qortal_qmail_alice_mail_'])
    mockFetchRoute(new RegExp(`query=qortal_qmail_alice_${SUFFIX}_mail_`), [
      inboxRow('a', 'bob', 5),
      { identifier: `qortal_qmail_alice_${SUFFIX}_mail_legacy`, name: 'bob', created: 4 },
      // somebody else's name that starts the same
      { identifier: `qortal_qmail_alice_x_${SUFFIX}_mail_other`, name: 'bob', created: 3 },
    ])
    mockFetchRoute(/query=qortal_qmail_alice_mail_/, [
      { identifier: '_mail_qortal_qmail_alice_mail_b', name: 'eve', created: 3 },
      { identifier: '_mail_qortal_qmail_alicex_mail_c', name: 'eve', created: 2 },
    ])
    const rows = await fetchRecentInboxMessagesForOwnedName('alice', ADDRESS)
    expect(rows.map((r) => r.id)).toEqual([
      `_mail_qortal_qmail_alice_${SUFFIX}_mail_a`,
      `qortal_qmail_alice_${SUFFIX}_mail_legacy`,
      '_mail_qortal_qmail_alice_mail_b',
    ])
    expect(fetchedUrls(SEARCH)).toHaveLength(2)
    expect(fetchedUrls(SEARCH)[0]).toContain('limit=20')

    // A second ask within the freshness window shares the answer: the same
    // query is not sent twice on first load (one search, not two).
    const again = await fetchRecentInboxMessagesForOwnedName('alice', ADDRESS)
    expect(again.map((r) => r.id)).toEqual(rows.map((r) => r.id))
    expect(fetchedUrls(SEARCH)).toHaveLength(2)
  })

  it('adds mail that reached the node late, and leaves out mail its sender deleted', async () => {
    const id = (name: string) => `_mail_qortal_qmail_alice_${SUFFIX}_mail_${name}`
    const store = makeStore()
    store.dispatch(upsertMessages([{ id: id('new'), user: 'bob', createdAt: 5000 }]))
    store.dispatch(addToHashMapMail({ id: id('gone'), user: 'bob', deleted: true }))
    render(<Provider store={store}><Harness /></Provider>)
    mockFetchRoute(SEARCH, [inboxRow('gone', 'bob', 6000), inboxRow('new', 'bob', 5000), inboxRow('late', 'bob', 4000)])
    await act(async () => {
      expect(await api!.checkNewMessages('alice', ADDRESS)).toBe(1)
    })
    expect(store.getState().mail.mailMessages.map((m: any) => m.id).sort()).toEqual([id('late'), id('new')])
  })

  it("shows an order mail from Q-Shop (no leading _mail_) in another name's inbox, on load, by the poll and as its first mail", async () => {
    const order = { identifier: `qortal_qmail_shop_${SUFFIX}_mail_order1`, name: 'buyer', created: 7 }
    mockFetchRoute(new RegExp(`query=qortal_qmail_shop_${SUFFIX}_mail_`), [order])
    mockFetchRoute(new RegExp(`query=_${SUFFIX}_mail_`), [order])
    mockFetchRoute(SEARCH, [])
    expect((await fetchInboxMessagesForOwnedName('shop', ADDRESS)).map((r) => r.id)).toEqual([order.identifier])
    expect((await fetchRecentInboxMessagesForOwnedName('shop', ADDRESS)).map((r) => r.id)).toEqual([order.identifier])
    expect(await ownedNamesWithRecentMail(['shop', 'news'], ADDRESS)).toEqual(['shop'])
  })

  it('finds the names that got their first mail with one search', async () => {
    mockFetchRoute(new RegExp(`query=_${SUFFIX}_mail_`), [
      { identifier: `_mail_qortal_qmail_shop_${SUFFIX}_mail_1`, name: 'bob', created: 2 },
      { identifier: `_mail_qortal_qmail_shopping_${SUFFIX}_mail_2`, name: 'bob', created: 1 },
    ])
    expect(await ownedNamesWithRecentMail(['shop', 'news'], ADDRESS)).toEqual(['shop'])
    expect(fetchedUrls(SEARCH)).toHaveLength(1)
    expect(await ownedNamesWithRecentMail([], ADDRESS)).toEqual([])
    expect(fetchedUrls(SEARCH)).toHaveLength(1)
  })

  describe('when more than one page of new mail arrived', () => {
    const all = Array.from({ length: 300 }, (_, i) => inboxRow(`n${i}`, 'bob', 9000 - i))
    const primary = `query=qortal_qmail_alice_${SUFFIX}_mail_`
    const serve = (rows = all) => {
      mockFetchRoute(new RegExp(`offset=20&.*${primary}|${primary}.*offset=20(&|$)`), rows.slice(20, 220))
      mockFetchRoute(new RegExp(`offset=220&.*${primary}|${primary}.*offset=220(&|$)`), rows.slice(220))
      mockFetchRoute(new RegExp(primary), rows.slice(0, 20))
      mockFetchRoute(SEARCH, [])
    }

    it('the poll for an owned name reads on to the first known mail', async () => {
      serve()
      const rows = await fetchRecentInboxMessagesForOwnedName('alice', ADDRESS, [{ id: all[250].identifier }])
      expect(rows).toHaveLength(300)
      expect(fetchedUrls(SEARCH)).toHaveLength(4)
    })

    it('and stops at one search when the first page has a known mail, or nothing is known', async () => {
      serve()
      expect(await fetchRecentInboxMessagesForOwnedName('alice', ADDRESS, [{ id: all[19].identifier }])).toHaveLength(20)
      resetSearchCache()
      expect(await fetchRecentInboxMessagesForOwnedName('alice', ADDRESS)).toHaveLength(20)
      expect(fetchedUrls(SEARCH)).toHaveLength(4)
    })

    it('the primary poll adds them all, newest first', async () => {
      serve()
      const store = makeStore()
      store.dispatch(upsertMessages([{ id: all[60].identifier, user: 'bob', createdAt: 1 }]))
      render(<Provider store={store}><Harness /></Provider>)
      let added = 0
      await act(async () => {
        added = await api!.checkNewMessages('alice', ADDRESS)
      })
      expect(added).toBe(219)
      const ids = store.getState().mail.mailMessages.map((row: any) => row.id)
      expect(ids.slice(0, 60)).toEqual(all.slice(0, 60).map(row => row.identifier))
      expect(new Set(ids).size).toBe(220)
    })

    it('adds nothing when an older page fails, so the next poll tries again', async () => {
      mockFetchRoute(/offset=20/, 'broken', { status: 500 })
      mockFetchRoute(SEARCH, all.slice(0, 20))
      const store = makeStore()
      store.dispatch(upsertMessages([{ id: 'older', user: 'bob', createdAt: 1 }]))
      render(<Provider store={store}><Harness /></Provider>)
      await act(async () => {
        expect(await api!.checkNewMessages('alice', ADDRESS)).toBe(0)
      })
      expect(store.getState().mail.mailMessages).toHaveLength(1)
    })
  })

  it('mergeNewRows prepends unknown rows and returns the same array when nothing is new', () => {
    const known = [{ id: 'b' }, { id: 'a' }]
    expect(mergeNewRows(known, [{ id: 'b' }])).toBe(known)
    expect(mergeNewRows(known, [{ id: 'c' }, { id: 'a' }])).toEqual([{ id: 'c' }, { id: 'b' }, { id: 'a' }])
  })

  it('fetchRecentInboxMessagesForSavedAlias keeps only _mail_qortal_qmail_<alias>_mail_ identifiers', async () => {
    mockFetchRoute(SEARCH, [
      { identifier: '_mail_qortal_qmail_shop_mail_1', name: 'bob', created: 2 },
      { identifier: '_mail_qortal_qmail_shopping_mail_2', name: 'bob', created: 1 },
    ])
    const rows = await fetchRecentInboxMessagesForSavedAlias('shop')
    expect(rows.map((r) => r.id)).toEqual(['_mail_qortal_qmail_shop_mail_1'])
    expect(await fetchRecentInboxMessagesForSavedAlias('')).toEqual([])
  })
})

describe('withoutDeletedRows', () => {
  it('drops rows whose hash entry is marked deleted and returns the same array otherwise', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { identifier: 'c' }]
    expect(withoutDeletedRows(rows, {})).toBe(rows)
    expect(withoutDeletedRows(rows, { a: { deleted: false }, z: { deleted: true } })).toBe(rows)
    expect(withoutDeletedRows(rows, { b: { deleted: true }, c: { deleted: true } })).toEqual([{ id: 'a' }])
    expect(withoutDeletedRows([], { a: { deleted: true } })).toEqual([])
  })
})

describe('group thread probe', () => {
  beforeEach(() => {
    resetSearchCache()
    resetThreadDataCache()
  })

  it('is the first header page the thread views fetch next, and ignores groups 10-19', async () => {
    mockFetchRoute(SEARCH, [
      { name: 'bob', service: 'MAIL', identifier: 'qortal_qmail_thread_group10_x', created: 2, metadata: { description: 'Other' } },
    ])
    await expect(hasGroupThreadActivity('1')).resolves.toBe(false)
    await fetchThreadPage({ id: '1', name: 'Devs' })
    expect(fetchedUrls(SEARCH)).toHaveLength(1)
  })
})
