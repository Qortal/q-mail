import { describe, expect, it } from 'vitest'
import { mockFetchRoute, mockQortalAction, qortalCalls } from '../test/setup'
import {
  PublishedStateReadError,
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
