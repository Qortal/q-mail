/**
 * What the user wrote stays in the composer, in Drafts, or is asked about:
 * a stored draft, a refreshed group list or a reply must not replace it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import Quill from 'quill'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { store } from '../../state/store'
import { addUser } from '../../state/features/authSlice'
import { mockQortalAction } from '../../test/setup'
import { resetNameCache } from '../../utils/nameCache'
import { NewMessage } from './NewMessage'
import { readComposeDrafts, saveComposeDraft } from './composeDrafts'

// jsdom has no layout; Quill asks for the caret's place when it takes focus.
Range.prototype.getBoundingClientRect = () => new DOMRect()

const address = 'QmeAddress'
const wait = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)))

const composer = (props: Record<string, any>) => (
  <Provider store={store}>
    <MemoryRouter>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <NewMessage
          inlineMode
          hideButton
          replyTo={null}
          setReplyTo={vi.fn()}
          setForwardInfo={vi.fn()}
          forwardInfo={null}
          ownedNames={['me', 'work']}
          {...props}
        />
      </HubThemeProvider>
    </MemoryRouter>
  </Provider>
)

function renderComposer(props: Record<string, any> = {}) {
  const utils = render(composer(props))
  const quill = () => Quill.find(utils.container.querySelector('.ql-container') as HTMLElement) as Quill
  return {
    ...utils,
    quill,
    body: () => quill().getText().trim(),
    write: (text: string) => act(() => void quill().insertText(0, text, 'user')),
    update: (next: Record<string, any>) => utils.rerender(composer(next)),
  }
}

const storeDraft = (key: string, fields: Record<string, any>) =>
  saveComposeDraft(address, key, {
    draftId: key,
    fromName: 'me',
    aliasValue: '',
    showAlias: false,
    showBCC: false,
    bccNames: [],
    subject: '',
    value: '',
    updatedAt: 1,
    kind: 'mail',
    ...fields,
  } as any)
const drafts = () => readComposeDrafts(address)

const fromField = () => screen.getByRole('combobox', { name: /From/ })
const toField = () => screen.getByPlaceholderText('Type a name or joined group') as HTMLInputElement
const subjectField = () => screen.getByPlaceholderText('Subject') as HTMLInputElement

beforeEach(() => {
  localStorage.clear()
  resetNameCache()
  store.dispatch(addUser({ name: 'me', address } as any))
  mockQortalAction('GET_NAME_DATA', (request: any) => ({ name: request.name, owner: `Q${request.name}owner` }))
  mockQortalAction('GET_ACCOUNT_DATA', (request: any) => ({ publicKey: `pk-${request.address}` }))
  mockQortalAction('SEARCH_NAMES', [])
})

describe('a composer opened with a prefill', () => {
  const composePrefill = { draftId: 1, fromName: 'me', toValue: 'Builders', toType: 'group', groupId: '7' }

  it('keeps the post when the joined groups or owned names are refreshed', async () => {
    const view = renderComposer({ composePrefill, joinedGroups: [{ id: 7, name: 'Builders' }] })
    await screen.findByText(/Group selected/)
    fireEvent.change(subjectField(), { target: { value: 'Meeting' } })
    view.write('See you all on Friday')

    view.update({
      composePrefill,
      joinedGroups: [{ id: 7, name: 'Builders', memberCount: 12 }],
      ownedNames: ['me', 'work', 'shop'],
    })
    await wait(50)
    expect(subjectField().value).toBe('Meeting')
    expect(view.body()).toBe('See you all on Friday')
    expect(toField().value).toBe('Builders')
  })

  it('applies the next prefill, and finds its group when the groups load later', async () => {
    const view = renderComposer({ composePrefill, joinedGroups: [] })
    await waitFor(() => expect(toField().value).toBe('Builders'))
    expect(screen.queryByText(/Group selected/)).toBeNull()
    view.update({ composePrefill, joinedGroups: [{ id: 7, name: 'Builders' }, { id: 8, name: 'Traders' }] })
    expect(await screen.findByText(/Group selected/)).toBeTruthy()

    view.write('For the builders')
    view.update({
      composePrefill: { ...composePrefill, draftId: 2, toValue: 'Traders', groupId: '8' },
      joinedGroups: [{ id: 7, name: 'Builders' }, { id: 8, name: 'Traders' }],
    })
    await waitFor(() => expect(toField().value).toBe('Traders'))
    expect(view.body()).toBe('')
  })
})

describe('a reply', () => {
  const received = { id: 'msg1', user: 'bob', subject: 'Lunch', createdAt: 1_760_000_000_000, textContentV2: '<p>Noon?</p>', to: ['me'], recipient: 'me' }

  it('opened from Drafts keeps the recipient it was saved with', async () => {
    storeDraft('me::carol::reply:msg1', {
      toName: 'carol',
      subject: 'Re: Lunch',
      value: '<p>Carol, can you answer Bob?</p>',
      replyTo: { id: 'msg1', user: 'bob' },
    })
    const view = renderComposer({
      replyTo: received,
      composePrefill: { draftId: 1, draftKey: 'me::carol::reply:msg1', fromName: 'me', toValue: 'carol', toType: 'name' },
    })
    await waitFor(() => expect(view.body()).toBe('Carol, can you answer Bob?'))
    await wait(500)
    expect(toField().value).toBe('carol')
    expect(Object.keys(drafts())).toEqual(['me::carol::reply:msg1'])
  })

  it('to mail one of our names sent goes to its original To, from that name', async () => {
    renderComposer({ replyTo: { ...received, user: 'work', to: ['bob'], cc: ['carl'], recipient: 'bob' }, replyAll: true })
    await waitFor(() => expect(toField().value).toBe('bob'))
    expect(fromField().textContent).toContain('work')
    expect(await screen.findByText('carl')).toBeTruthy()
    expect(screen.queryByText('bob')).toBeNull()
  })

  it('to received mail still goes to the sender', async () => {
    renderComposer({ replyTo: received })
    await waitFor(() => expect(toField().value).toBe('bob'))
    expect(fromField().textContent).toContain('me')
  })
})
