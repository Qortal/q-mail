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
const typeTo = (value: string) => fireEvent.change(toField(), { target: { value } })
const pickFrom = async (name: string) => {
  fireEvent.mouseDown(fromField())
  fireEvent.click(await screen.findByRole('option', { name }))
}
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
    // Writing goes on where it ended.
    await waitFor(() => expect((Quill.find(document.querySelector('.ql-container')!) as Quill).getSelection()?.index).toBe(26))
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

describe('drafts and the recipient', () => {
  const aliceDraft = { toName: 'alice', subject: 'Old plans', value: '<p>An old draft to Alice</p>' }

  it('loads the stored draft into an untouched composer', async () => {
    storeDraft('me::alice', aliceDraft)
    const view = renderComposer()
    typeTo('alice')
    await waitFor(() => expect(view.body()).toBe('An old draft to Alice'))
    expect(subjectField().value).toBe('Old plans')
    await wait(500)
    expect(Object.keys(drafts())).toEqual(['me::alice'])
  })

  it('keeps a body written before the recipient, next to the draft already stored for them', async () => {
    storeDraft('me::alice', aliceDraft)
    const view = renderComposer()
    view.write('A long new message')
    typeTo('alice')
    await wait(500)
    expect(view.body()).toBe('A long new message')
    expect(subjectField().value).toBe('')
    expect(drafts()['me::alice'].value).toBe(aliceDraft.value)
    const [newKey] = Object.keys(drafts()).filter(key => key !== 'me::alice')
    expect(drafts()[newKey]).toMatchObject({ toName: 'alice', value: '<p>A long new message</p>' })

    // More text goes to the same new draft, and Discard deletes only that one.
    view.write('Still: ')
    await wait(500)
    expect(Object.keys(drafts()).sort()).toEqual(['me::alice', newKey].sort())
    expect(drafts()[newKey].value).toContain('Still: A long new message')
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Discard' })).at(-1)!)
    await waitFor(() => expect(Object.keys(drafts())).toEqual(['me::alice']))
  })

  it('reopens such a second draft and keeps it under its own key', async () => {
    storeDraft('me::alice', aliceDraft)
    storeDraft('me::alice::copy:abc', { toName: 'alice', value: '<p>The other one</p>' })
    const view = renderComposer({
      composePrefill: { draftId: 1, draftKey: 'me::alice::copy:abc', fromName: 'me', toValue: 'alice', toType: 'name' },
    })
    await waitFor(() => expect(view.body()).toBe('The other one'))
    view.write('Edited: ')
    await wait(500)
    expect(Object.keys(drafts()).sort()).toEqual(['me::alice', 'me::alice::copy:abc'])
    expect(drafts()['me::alice'].value).toBe(aliceDraft.value)
    expect(drafts()['me::alice::copy:abc'].value).toContain('Edited: The other one')
  })

  it('emptying the composer does not delete the other draft for that name', async () => {
    storeDraft('me::alice', aliceDraft)
    const view = renderComposer()
    view.write('Never mind')
    typeTo('alice')
    await wait(500)
    act(() => void view.quill().deleteText(0, view.quill().getLength(), 'user'))
    await wait(500)
    expect(Object.keys(drafts())).toEqual(['me::alice'])
  })

  it('keeps a forward as it is, untouched or not', async () => {
    storeDraft('me::alice', aliceDraft)
    const forwardInfo = {
      message: { id: 'm1', user: 'bob', subject: 'Report', createdAt: 1_760_000_000_000, textContentV2: '<p>The numbers</p>', attachments: [] },
      to: 'me',
    }
    const view = renderComposer({ forwardInfo })
    await waitFor(() => expect(view.body()).toContain('The numbers'))
    typeTo('alice')
    await wait(500)
    expect(view.body()).toContain('The numbers')
    expect(subjectField().value).toBe('Fwd: Report')
    expect(drafts()).toMatchObject({ 'me::alice': { value: aliceDraft.value } })
    expect(Object.keys(drafts())).toEqual(['me::alice'])
  })

  it('keeps what is written when From changes to a name with its own draft', async () => {
    storeDraft('work::alice', { ...aliceDraft, fromName: 'work' })
    const view = renderComposer()
    typeTo('alice')
    view.write('From me')
    await waitFor(() => expect(Object.keys(drafts())).toContain('me::alice'))
    await pickFrom('work')
    await wait(500)
    expect(view.body()).toBe('From me')
    expect(drafts()['work::alice'].value).toBe(aliceDraft.value)
    // The draft moved along with From.
    expect(drafts()['me::alice']).toBeUndefined()
    expect(Object.values(drafts()).map(draft => draft.value)).toContain('<p>From me</p>')
  })

  it('leaves no draft under a half-typed name', async () => {
    const view = renderComposer()
    view.write('Hello John')
    typeTo('jo')
    await waitFor(() => expect(Object.keys(drafts())).toEqual(['me::jo']))
    typeTo('john')
    await waitFor(() => expect(Object.keys(drafts())).toEqual(['me::john']))
    expect(drafts()['me::john'].value).toBe('<p>Hello John</p>')
  })

  it('leaves the draft of a name that was only typed through alone', async () => {
    storeDraft('me::jo', { toName: 'jo', subject: 'For Jo', value: '<p>A draft to Jo</p>' })
    const written = renderComposer()
    written.write('Hello John')
    typeTo('jo')
    await wait(500)
    typeTo('john')
    await wait(500)
    expect(Object.keys(drafts()).sort()).toEqual(['me::jo', 'me::john'])
    expect(drafts()['me::jo'].value).toBe('<p>A draft to Jo</p>')
    written.unmount()

    // Untouched: Jo's draft loads, and goes away again for the next name.
    const empty = renderComposer()
    typeTo('jo')
    await waitFor(() => expect(empty.body()).toBe('A draft to Jo'))
    await wait(500)
    typeTo('joan')
    await wait(500)
    expect(empty.body()).toBe('')
    expect(subjectField().value).toBe('')
    typeTo('john')
    await waitFor(() => expect(empty.body()).toBe('Hello John'))
    await wait(500)
    expect(Object.keys(drafts()).sort()).toEqual(['me::jo', 'me::john'])
    expect(drafts()['me::jo'].subject).toBe('For Jo')
  })

  describe('stored before its Cc names were looked up', () => {
    const jo = { toName: 'jo', value: '<p>A draft to Jo</p>', ccPending: ['carol'] }
    const john = { toName: 'john', value: '<p>A draft to John</p>' }
    const noCarol = () =>
      mockQortalAction('GET_NAME_DATA', (request: any) => {
        if (request.name === 'carol') throw new Error('name not found')
        return { name: request.name, owner: `Q${request.name}owner` }
      })

    it.each([['found', () => undefined], ['not found', noCarol]])('goes away again when the name typed goes on (Cc name %s)', async (_, setUp) => {
      setUp()
      storeDraft('me::jo', jo)
      storeDraft('me::john', john)
      const before = drafts()
      const view = renderComposer()
      await screen.findByText('me')
      typeTo('jo')
      await waitFor(() => expect(view.body()).toBe('A draft to Jo'))
      await wait(500)

      typeTo('john')
      await waitFor(() => expect(view.body()).toBe('A draft to John'))
      await wait(500)
      expect(view.body()).toBe('A draft to John')
      expect(screen.queryByText('carol')).toBeNull()
      expect(drafts()).toEqual(before)
    })

    it.each([['found', () => undefined], ['not found', noCarol]])('is not saved again just for being opened (Cc name %s)', async (_, setUp) => {
      setUp()
      storeDraft('me::jo', jo)
      const before = drafts()
      const view = renderComposer({
        composePrefill: { draftId: 1, draftKey: 'me::jo', fromName: 'me', toValue: 'jo', toType: 'name' },
      })
      await waitFor(() => expect(view.body()).toBe('A draft to Jo'))
      await wait(600)
      expect(drafts()).toEqual(before)
    })
  })

  it.each(['Cc', 'Bcc'])('a %s name still being checked never lands unseen on the mail to the next name', async row => {
    let answer = () => {}
    const answered = new Promise<void>(resolve => (answer = resolve))
    mockQortalAction('GET_NAME_DATA', async (request: any) => {
      if (request.name === 'carol') await answered
      return { name: request.name, owner: `Q${request.name}owner` }
    })
    storeDraft('me::jo', { toName: 'jo', value: '<p>A draft to Jo</p>' })
    storeDraft('me::john', { toName: 'john', value: '<p>A draft to John</p>' })
    const view = renderComposer()
    await screen.findByText('me')
    typeTo('jo')
    await waitFor(() => expect(view.body()).toBe('A draft to Jo'))
    await wait(500)
    fireEvent.click(screen.getByRole('button', { name: row }))
    const field = await screen.findByRole('textbox', { name: `${row} name` })
    fireEvent.change(field, { target: { value: 'carol' } })
    fireEvent.blur(field)
    typeTo('john')
    await wait(500)
    await act(async () => answer())
    await wait(600)

    expect(await screen.findByText('carol')).toBeTruthy()
    expect(view.body()).toBe('A draft to Jo')
    expect(drafts()['me::john'].value).toBe('<p>A draft to John</p>')
    expect(drafts()['me::john'].ccNames).toBeUndefined()
    expect(drafts()['me::john'].bccNames).toEqual([])
  })

  it('a pending Cc name the user puts in Bcc does not come back in Cc', async () => {
    let known = false
    mockQortalAction('GET_NAME_DATA', (request: any) => {
      if (request.name === 'carol' && !known) throw new Error('name not found')
      return { name: request.name, owner: `Q${request.name}owner` }
    })
    storeDraft('me::jo', { toName: 'jo', value: '<p>A draft to Jo</p>', ccPending: ['carol'] })
    const view = renderComposer()
    await screen.findByText('me')
    typeTo('jo')
    await waitFor(() => expect(view.body()).toBe('A draft to Jo'))
    await wait(500)
    known = true
    resetNameCache()
    fireEvent.click(screen.getByRole('button', { name: 'Bcc' }))
    const field = await screen.findByRole('textbox', { name: 'Bcc name' })
    fireEvent.change(field, { target: { value: 'carol' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await screen.findByText('carol')
    await waitFor(() => expect(drafts()['me::jo'].bccNames.map(item => item.name)).toEqual(['carol']))
    await waitFor(() => expect(drafts()['me::jo'].ccPending).toBeUndefined(), { timeout: 5000 })
  })

  it('saves a Cc name taken out of the draft', async () => {
    const chip = (name: string) => ({ name, publicKey: `pk-${name}`, address: `Q${name}owner` })
    storeDraft('me::jo', { toName: 'jo', value: '<p>A draft to Jo</p>', ccNames: [chip('carol'), chip('dave')], showCC: true })
    const view = renderComposer()
    await screen.findByText('me')
    typeTo('jo')
    await waitFor(() => expect(view.body()).toBe('A draft to Jo'))
    await wait(500)
    const chipOf = (await screen.findByText('carol')).closest('.MuiChip-root') as HTMLElement
    fireEvent.click(chipOf.querySelector('.MuiChip-deleteIcon') as Element)
    await wait(600)
    expect(drafts()['me::jo'].ccNames?.map(item => item.name)).toEqual(['dave'])
  })

  it('does not take the linked reply alias for something the user wrote', async () => {
    storeDraft('me::alice', { ...aliceDraft, aliasValue: 'shadow', showAlias: true })
    const view = renderComposer({ requireSenderAlias: true, defaultReplyAlias: 'shadow' })
    typeTo('ali')
    await wait(500)
    expect(Object.keys(drafts())).toEqual(['me::alice'])
    typeTo('alice')
    await waitFor(() => expect(view.body()).toBe('An old draft to Alice'))
  })

  it('picking Compose during a reply leaves the reply draft stored', async () => {
    const replyTo = { id: 'msg1', user: 'bob', subject: 'Lunch', createdAt: 1_760_000_000_000, textContentV2: '<p>Noon?</p>', to: ['me'], recipient: 'me' }
    const view = renderComposer({ replyTo })
    await waitFor(() => expect(toField().value).toBe('bob'))
    view.write('Yes')
    await waitFor(() => expect(Object.keys(drafts())).toEqual(['me::bob::reply:msg1']))
    view.update({ replyTo: null })
    act(() => void view.quill().deleteText(0, view.quill().getLength(), 'user'))
    await wait(500)
    expect(Object.keys(drafts())).toEqual(['me::bob::reply:msg1'])
  })
})
