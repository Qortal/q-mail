import { describe, expect, it } from 'vitest'
import { mockFetchRoute, mockQortalAction, qortalCalls } from '../test/setup'
import {
  PublishedStateReadError,
  decodePublishedStateDocument,
  fetchPublishedStateDocument,
  publishedStateLoadFailureMessage,
  publishedStateVersion,
  readPublishedMailStateFromQdn,
  replacePublishedStateMessage,
} from './publishedMailStateRemote'
import { objectToBase64 } from './toBase64'

describe('readPublishedMailStateFromQdn', () => {
  it('resolves to null without fetching when the name never published a state', async () => {
    mockFetchRoute('/arbitrary/resources/search', [])
    await expect(readPublishedMailStateFromQdn('bob')).resolves.toBeNull()
    expect(qortalCalls('FETCH_QDN_RESOURCE')).toHaveLength(0)
  })

  it('fetches, decrypts and parses the published document', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    const encoded = await objectToBase64({ version: 1, messages: { m1: { read: true } }, archived: { a: { at: 3 } } })
    mockQortalAction('FETCH_QDN_RESOURCE', 'ciphertext')
    mockQortalAction('DECRYPT_DATA', encoded)
    const parsed = await readPublishedMailStateFromQdn('bob')
    expect(parsed?.messages).toEqual({ m1: { read: true } })
    expect(parsed?.archived).toEqual({ a: { at: 3 } })
    expect(qortalCalls('FETCH_QDN_RESOURCE')[0]).toMatchObject({
      name: 'bob',
      service: 'DOCUMENT_PRIVATE',
      identifier: 'qmail_state_v1',
    })
  })

  it('reads it again only when it is newer than the known one, or its time is unknown', async () => {
    const row: Record<string, unknown> = { name: 'bob', identifier: 'qmail_state_v1', created: 100, updated: 500 }
    mockFetchRoute('/arbitrary/resources/search', [row])
    const encoded = await objectToBase64({ version: 1, messages: { m1: { read: true } } })
    mockQortalAction('GET_QDN_RESOURCE_STATUS', { status: 'READY' })
    mockQortalAction('FETCH_QDN_RESOURCE', 'ciphertext')
    mockQortalAction('DECRYPT_DATA', encoded)
    await expect(readPublishedMailStateFromQdn('bob', { knownVersion: 500 })).resolves.toBeNull()
    expect(qortalCalls()).toHaveLength(0)
    expect((await readPublishedMailStateFromQdn('bob', { knownVersion: 400 }))?.messages).toEqual({ m1: { read: true } })
    expect((await readPublishedMailStateFromQdn('bob', { knownVersion: null }))?.messages).toEqual({ m1: { read: true } })
    expect(publishedStateVersion(row)).toBe(500)
    expect(publishedStateVersion({ created: 100 })).toBe(100)
    expect(publishedStateVersion({})).toBeNull()
    expect(publishedStateVersion(undefined)).toBeNull()
  })

  it('throws when the document exists but cannot be fetched, so the publish is refused', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    mockQortalAction('FETCH_QDN_RESOURCE', () => {
      throw new Error('timeout')
    })
    await expect(readPublishedMailStateFromQdn('bob')).rejects.toThrow()
  })

  it('says the fetch failed, with the last status, when the node cannot get the document', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    mockQortalAction('GET_QDN_RESOURCE_STATUS', { status: 'MISSING_DATA' })
    mockQortalAction('FETCH_QDN_RESOURCE', () => {
      throw new Error('timeout')
    })
    const error = await readPublishedMailStateFromQdn('bob', {
      downloadWaitMs: 5,
      statusIntervalMs: 1,
    }).catch((e) => e)
    expect(error).toBeInstanceOf(PublishedStateReadError)
    expect(error.stage).toBe('fetch')
    expect(error.lastStatus).toBe('MISSING_DATA')
  })

  it('starts the download and waits until the document is ready before fetching', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    const statuses = ['DOWNLOADING', 'DOWNLOADING', 'READY']
    mockQortalAction('GET_QDN_RESOURCE_STATUS', () => ({ status: statuses.shift() ?? 'READY' }))
    const encoded = await objectToBase64({ version: 1, messages: {}, archived: {} })
    mockQortalAction('FETCH_QDN_RESOURCE', () => {
      expect(statuses).toHaveLength(0)
      return 'ciphertext'
    })
    mockQortalAction('DECRYPT_DATA', encoded)
    await expect(
      readPublishedMailStateFromQdn('bob', { downloadWaitMs: 1_000, statusIntervalMs: 1 })
    ).resolves.not.toBeNull()
    expect(qortalCalls('GET_QDN_RESOURCE_STATUS')).toHaveLength(3)
    expect(qortalCalls('GET_QDN_RESOURCE_STATUS')[0]).toMatchObject({
      build: true,
      name: 'bob',
      service: 'DOCUMENT_PRIVATE',
      identifier: 'qmail_state_v1',
    })
  })

  it('says the decrypt failed when encrypted data arrives but will not decrypt', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    // base64 of "qortalGroupEncryptedData" followed by more bytes.
    mockQortalAction('FETCH_QDN_RESOURCE', btoa('qortalGroupEncryptedData\u0001\u0002\u0003'))
    mockQortalAction('DECRYPT_DATA', () => {
      throw new Error('Unable to decrypt')
    })
    const error = await readPublishedMailStateFromQdn('bob').catch((e) => e)
    expect(error).toBeInstanceOf(PublishedStateReadError)
    expect(error.stage).toBe('decrypt')
  })

  it('still reads an old plaintext document when DECRYPT_DATA refuses it', async () => {
    mockFetchRoute('/arbitrary/resources/search', [{ name: 'bob', identifier: 'qmail_state_v1' }])
    const encoded = await objectToBase64({ version: 1, messages: { m1: { read: true } } })
    mockQortalAction('FETCH_QDN_RESOURCE', encoded)
    mockQortalAction('DECRYPT_DATA', () => {
      throw new Error('not encrypted')
    })
    const parsed = await readPublishedMailStateFromQdn('bob')
    expect(parsed?.messages).toEqual({ m1: { read: true } })
  })
})

describe('replacePublishedStateMessage', () => {
  it('names the failed step and what replacing loses', () => {
    expect(replacePublishedStateMessage('fetch')).toMatch(/could not download/)
    expect(replacePublishedStateMessage('decrypt')).toMatch(/could not be decrypted/)
    expect(replacePublishedStateMessage('fetch')).toMatch(/saved only from another device would be lost/)
  })
})

describe('fetchPublishedStateDocument (the sign-in load)', () => {
  it('starts the download, waits for it, then returns the document as fetched', async () => {
    const statuses = ['DOWNLOADING', 'READY']
    mockQortalAction('GET_QDN_RESOURCE_STATUS', () => ({ status: statuses.shift() ?? 'READY' }))
    mockQortalAction('FETCH_QDN_RESOURCE', 'ciphertext')
    await expect(
      fetchPublishedStateDocument('bob', { downloadWaitMs: 1_000, statusIntervalMs: 1 })
    ).resolves.toBe('ciphertext')
    expect(qortalCalls('GET_QDN_RESOURCE_STATUS')).toHaveLength(2)
    expect(qortalCalls('GET_QDN_RESOURCE_STATUS')[0]).toMatchObject({ build: true, name: 'bob' })
  })

  it('throws a fetch failure, never an empty document, when nothing arrives', async () => {
    mockQortalAction('GET_QDN_RESOURCE_STATUS', { status: 'MISSING_DATA' })
    mockQortalAction('FETCH_QDN_RESOURCE', '')
    const error = await fetchPublishedStateDocument('bob', {
      downloadWaitMs: 5,
      statusIntervalMs: 1,
    }).catch((e) => e)
    expect(error).toBeInstanceOf(PublishedStateReadError)
    expect(error.stage).toBe('fetch')
    expect(error.lastStatus).toBe('MISSING_DATA')
  })
})

describe('decodePublishedStateDocument', () => {
  it('decrypts and parses a fetched document', async () => {
    const encoded = await objectToBase64({ version: 1, messages: { m1: { read: true } } })
    mockQortalAction('DECRYPT_DATA', encoded)
    const parsed = await decodePublishedStateDocument('ciphertext')
    expect(parsed?.messages).toEqual({ m1: { read: true } })
  })

  it('throws a decrypt failure for encrypted data that will not decrypt', async () => {
    mockQortalAction('DECRYPT_DATA', () => {
      throw new Error('Unable to decrypt')
    })
    const error = await decodePublishedStateDocument(
      btoa('qortalGroupEncryptedData\u0001\u0002\u0003')
    ).catch((e) => e)
    expect(error).toBeInstanceOf(PublishedStateReadError)
    expect(error.stage).toBe('decrypt')
  })

  it('throws a decrypt failure for data that is neither encrypted nor JSON', async () => {
    mockQortalAction('DECRYPT_DATA', () => {
      throw new Error('not encrypted')
    })
    const error = await decodePublishedStateDocument(btoa('not a state document')).catch((e) => e)
    expect(error).toBeInstanceOf(PublishedStateReadError)
    expect(error.stage).toBe('decrypt')
  })
})

describe('publishedStateLoadFailureMessage', () => {
  it('says the state did not load, why, and what is missing because of it', () => {
    expect(publishedStateLoadFailureMessage('fetch')).toMatch(/couldn't be downloaded yet/)
    expect(publishedStateLoadFailureMessage('decrypt')).toMatch(/couldn't be decrypted/)
    for (const failure of ['fetch', 'decrypt'] as const) {
      expect(publishedStateLoadFailureMessage(failure)).toMatch(
        /read marks and archived mail from your other devices are missing/
      )
    }
  })
})
