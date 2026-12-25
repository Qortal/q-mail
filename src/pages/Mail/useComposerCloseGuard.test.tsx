/**
 * Closing the composer with text no draft keeps: the question, and Back on a
 * phone, which has already left the composer's router entry when it is asked.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import Quill from 'quill'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { topBackLayer } from '../../layout/backStack'
import { subPaneOf, usePhoneBackClose } from '../../layout/usePhoneBackClose'
import { store } from '../../state/store'
import { addUser } from '../../state/features/authSlice'
import { mockQortalAction } from '../../test/setup'
import { resetNameCache } from '../../utils/nameCache'
import { NewMessage } from './NewMessage'
import { readComposeDrafts } from './composeDrafts'
import { useComposerCloseGuard, useComposerSecondEntryBack } from './useComposerCloseGuard'

// jsdom has no layout; Quill asks for the caret's place when it takes focus.
Range.prototype.getBoundingClientRect = () => new DOMRect()

const address = 'QmeAddress'
const noop = () => {}

/** The composer as Mail.tsx shows it, over an inbox. */
function Page({ phone, forwardInfo = null }: { phone: boolean; forwardInfo?: any }) {
  const [composing, setComposing] = useState(false)
  const { closeGuardRef, backKey, closeComposer, closeComposerOnBack } = useComposerCloseGuard()
  const close = () => setComposing(false)
  usePhoneBackClose({ enabled: phone, activeKey: composing ? backKey : null, onBack: () => closeComposerOnBack(close) })
  useComposerSecondEntryBack(phone && composing ? backKey : null, () => closeComposerOnBack(close))
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="pane">{subPaneOf(useLocation().state) ?? 'none'}</p>
      <button onClick={() => navigate(-1)}>hardware back</button>
      <button onClick={() => setComposing(true)}>open composer</button>
      <button onClick={() => closeComposer(close)}>back arrow</button>
      {composing && (
        <NewMessage
          inlineMode
          hideButton
          replyTo={null}
          setReplyTo={noop}
          setForwardInfo={noop}
          forwardInfo={forwardInfo}
          ownedNames={OWNED}
          joinedGroups={GROUPS}
          onRequestClose={close}
          closeGuardRef={closeGuardRef}
        />
      )}
    </>
  )
}
const OWNED = ['me']
const GROUPS = [{ id: 7, name: 'Builders' }]

async function open(phone: boolean, forwardInfo?: any) {
  const view = render(
    <Provider store={store}>
      <MemoryRouter>
        <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
          <Page phone={phone} forwardInfo={forwardInfo} />
        </HubThemeProvider>
      </MemoryRouter>
    </Provider>
  )
  await press('open composer')
  const quill = () => Quill.find(view.container.querySelector('.ql-container') as HTMLElement) as Quill
  return { ...view, quill, write: (text: string) => act(() => void quill().insertText(0, text, 'user')) }
}

// `hidden`: an open dialog hides the page behind it from the accessibility tree.
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name, hidden: true })))
const typeTo = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('Type a name or joined group'), { target: { value } })
const composerOpen = () => screen.queryByPlaceholderText('Subject') !== null
const question = () => screen.queryByText('Discard this message?')
const pane = () => screen.getByTestId('pane').textContent
const discard = () => fireEvent.click(screen.getAllByRole('button', { name: 'Discard' }).at(-1)!)

beforeEach(() => {
  localStorage.clear()
  resetNameCache()
  store.dispatch(addUser({ name: 'me', address } as any))
  mockQortalAction('GET_NAME_DATA', (request: any) => ({ name: request.name, owner: `Q${request.name}owner` }))
  mockQortalAction('GET_ACCOUNT_DATA', (request: any) => ({ publicKey: `pk-${request.address}` }))
  mockQortalAction('SEARCH_NAMES', [])
})

describe('closing the composer', () => {
  it('asks when the text has no recipient, and closes only after Discard', async () => {
    const view = await open(false)
    view.write('Nobody to send this to yet')
    await press('back arrow')
    expect(question()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question()).toBeNull())
    expect(view.quill().getText()).toContain('Nobody to send this to yet')

    await press('back arrow')
    discard()
    await waitFor(() => expect(composerOpen()).toBe(false))
  })

  it('asks for a new group thread, and Discard leaves no draft of a name typed on the way', async () => {
    const view = await open(false)
    view.write('Hello builders')
    typeTo('Buil')
    await waitFor(() => expect(Object.keys(readComposeDrafts(address))).toEqual(['me::buil']))
    typeTo('Builders')
    await screen.findByText(/Group selected/)
    view.write('More: ')
    await press('back arrow')
    expect(question()).toBeTruthy()
    discard()
    await waitFor(() => expect(composerOpen()).toBe(false))
    expect(readComposeDrafts(address)).toEqual({})
  })

  it('does not ask with nothing written, or for an untouched forward', async () => {
    const first = await open(false)
    await press('back arrow')
    expect(composerOpen()).toBe(false)
    first.unmount()

    await open(false, { message: { id: 'm1', user: 'bob', subject: 'Report', createdAt: 1, textContentV2: '<p>Numbers</p>', attachments: [] }, to: 'me' })
    await waitFor(() => expect(screen.getByPlaceholderText('Subject')).toHaveProperty('value', 'Fwd: Report'))
    await press('back arrow')
    expect(question()).toBeNull()
    expect(composerOpen()).toBe(false)
  })

  it('does not ask for mail to a name: the draft is saved first, also right after typing', async () => {
    const view = await open(false)
    view.write('Hi Bob')
    typeTo('bob')
    await press('back arrow')
    expect(question()).toBeNull()
    expect(composerOpen()).toBe(false)
    expect(readComposeDrafts(address)['me::bob'].value).toBe('<p>Hi Bob</p>')
  })
})

describe('Back on a phone', () => {
  beforeEach(() => {
    const matchMedia = window.matchMedia
    window.matchMedia = (query: string) => ({ ...matchMedia(query), matches: query.includes('max-width') })
    return () => {
      window.matchMedia = matchMedia
    }
  })

  it('works again after Keep editing, whichever way the question is answered', async () => {
    const historyBack = vi.spyOn(window.history, 'back')
    const view = await open(true)
    expect(pane()).toBe('compose')
    view.write('Nobody to send this to yet')

    await press('hardware back')
    await waitFor(() => expect(question()).toBeTruthy())
    // Full screen on a phone, with a router entry of its own.
    expect(topBackLayer()!.overlay).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question()).toBeNull())
    expect(composerOpen()).toBe(true)
    expect(pane()).not.toBe('none')

    // Back asks again; Back in the question itself means Keep editing.
    await press('hardware back')
    await waitFor(() => expect(question()).toBeTruthy())
    await press('hardware back')
    await waitFor(() => expect(question()).toBeNull())
    expect(composerOpen()).toBe(true)
    expect(pane()).not.toBe('none')

    await press('hardware back')
    await waitFor(() => expect(question()).toBeTruthy())
    discard()
    await waitFor(() => expect(composerOpen()).toBe(false))
    await waitFor(() => expect(pane()).toBe('none'))
    expect(historyBack).not.toHaveBeenCalled()
  })

  // Each question closed with its own button leaves one more composer entry.
  it.each([1, 2])('asks on every press after the back arrow and Keep editing (%i times)', async times => {
    const view = await open(true)
    view.write('Nobody to send this to yet')
    for (let i = 0; i < times; i++) {
      await press('back arrow')
      await waitFor(() => expect(question()).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(question()).toBeNull())
    }

    for (let i = 0; i < 3; i++) {
      await press('hardware back')
      await waitFor(() => expect(question()).toBeTruthy())
      // Back in the question itself only closes the question.
      await press('hardware back')
      await waitFor(() => expect(question()).toBeNull())
      expect(composerOpen()).toBe(true)
    }

    // With nothing to lose the next press closes the composer.
    act(() => view.quill().setText('', 'user'))
    await press('hardware back')
    expect(question()).toBeNull()
    expect(composerOpen()).toBe(false)
  })

  it('a swipe asks too, and Back closes at once when nothing is lost', async () => {
    const view = await open(true)
    view.write('x')
    await act(async () => topBackLayer()!.close())
    await waitFor(() => expect(question()).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(question()).toBeNull())

    act(() => void view.quill().deleteText(0, 1, 'user'))
    await press('hardware back')
    expect(question()).toBeNull()
    expect(composerOpen()).toBe(false)
  })
})

describe('Mail.tsx and the composer', () => {
  // Read from the source: rendering Mail needs the whole app.
  const source = readFileSync(path.join(process.cwd(), 'src/pages/Mail/Mail.tsx'), 'utf8')

  it('asks on the back arrow, Esc, Back and another mailbox, not after a send or Discard', () => {
    expect(source).toMatch(/onBack=\{requestComposerClose\}\s*backLabel="Close composer"/)
    expect(source).toContain('else if (isComposeView) requestComposerClose();')
    expect(source).toContain('if (isComposeView) closeComposerOnBack(handleComposerClose);')
    expect(source).toContain('closeComposer(() => selectSidebarItem(itemId));')
    expect(source).toMatch(/onRequestClose=\{handleComposerClose\}\s*closeGuardRef=\{composerCloseGuardRef\}/)
  })
})
