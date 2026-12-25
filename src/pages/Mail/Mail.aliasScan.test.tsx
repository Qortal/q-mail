import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider } from 'react-redux'
import { AppShellContext, type AppShellContextValue } from '../../app-shell/AppShellContext'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { store } from '../../state/store'
import { addUser } from '../../state/features/authSlice'
import { mockFetchRoute, mockQortalAction } from '../../test/setup'
import { resetSearchCache } from '../../utils/qdnSearch'
import {
  readAliasScanSeenFromStorage,
  writeAliasScanCheckpointToStorage,
  writeAliasScanRetryToStorage,
} from './aliasScan'
import { Mail } from './Mail'

const ALICE = 'QAliceAddressXYZ123'
const BOB = 'QBobAddressXYZ12345'

const shell = {
  state: { settings: { textSize: 'medium' } },
  registerMailSync: () => {},
} as unknown as AppShellContextValue

const watchedAliases = (address: string) =>
  JSON.parse(localStorage.getItem(`qmail_watched_aliases_${address}`) || '[]')

describe('alias scan on the mail page', () => {
  beforeEach(() => {
    resetSearchCache()
    localStorage.setItem('qmail_watched_aliases_' + ALICE, JSON.stringify(['Zoo']))
  })

  it('keeps found aliases while a retry still waits, also for an address that signed out', async () => {
    const waiting = [0, 1].map(i => ({ name: `n${i}`, identifier: `_mail_qortal_qmail_late_mail_${i}` }))
    writeAliasScanRetryToStorage(ALICE, waiting)
    // Everything older is done, so the walk reads one new message.
    writeAliasScanCheckpointToStorage(ALICE, {
      lastProcessedTimestamp: 5,
      lastProcessedIdentifier: 'x',
      updatedAt: 1,
      intervals: [{ hi: 5, lo: 1, count: 5 }],
      complete: true,
    })
    mockFetchRoute(/query=qortal_qmail_&/, [
      { name: 'carol', identifier: '_mail_qortal_qmail_shop_mail_9', created: 9 },
      { name: 'dave', identifier: '_mail_qortal_qmail_old_mail_5', created: 5 },
    ])
    mockFetchRoute('/', [])
    let answerFirstRetry: (data: string) => void = () => {}
    const asked: string[] = []
    mockQortalAction('FETCH_QDN_RESOURCE', (request: any) => {
      asked.push(request.name)
      if (request.name === 'n0') return new Promise(resolve => (answerFirstRetry = resolve))
      if (request.name === 'n1') return new Promise(() => {})
      return 'shop'
    })
    mockQortalAction('DECRYPT_DATA', (request: any) => btoa(JSON.stringify({ recipient: request.encryptedData })))

    store.dispatch(addUser({ address: ALICE, publicKey: 'PK', name: 'alice' }))
    render(
      <Provider store={store}>
        <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
          <AppShellContext.Provider value={shell}>
            <MemoryRouter>
              <Mail isFromTo={false} />
            </MemoryRouter>
          </AppShellContext.Provider>
        </HubThemeProvider>
      </Provider>
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Open mailboxes menu' }))
    fireEvent.click((await screen.findAllByText('Aliases'))[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Check new mail' }))

    await screen.findByText('Trying 2 messages that were not on your node')
    expect(readAliasScanSeenFromStorage(ALICE)).toEqual(['carol|_mail_qortal_qmail_shop_mail_9'])
    expect(watchedAliases(ALICE)).toEqual(['shop', 'Zoo'])

    act(() => {
      store.dispatch(addUser({ address: BOB, publicKey: 'PK2', name: 'bob' }))
    })
    await act(async () => answerFirstRetry('late'))
    await waitFor(() => expect(asked).toContain('n1'))
    expect(watchedAliases(ALICE)).toEqual(['late', 'shop', 'Zoo'])
    expect(watchedAliases(BOB)).toEqual([])
  }, 20_000)
})
