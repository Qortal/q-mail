/**
 * Reply on a thread post: its quote reaches the composer, also when the
 * thread has a stored draft, and a quote nobody answered is not a draft.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import Quill from 'quill'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { store } from '../../state/store'
import { addUser } from '../../state/features/authSlice'
import { executeEvent } from '../../utils/events'
import { NewThread } from './NewThread'
import { buildReplyQuoteHtml } from './Thread'
import { readComposeDrafts, saveComposeDraft, threadDraftWithQuote } from './composeDrafts'

const address = 'QmeAddress'
const threadId = 'qortal_qmail_thread_group7_t1'
const key = `thread::7::${threadId}`
const quoteOf = (name: string, text: string) =>
  buildReplyQuoteHtml({ name, created: Date.UTC(2026, 0, 2, 3, 4, 5), textContentV2: `<p>${text}</p>` })
const quoteA = quoteOf('alice', 'Shall we meet on "Friday" & bring  cake?')
const quoteB = quoteOf('bob', 'Who has the keys?')

const wait = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)))
const editor = () => Quill.find(document.querySelector('.ql-container') as HTMLElement) as Quill
const text = () => editor().getText()
const drafts = () => readComposeDrafts(address)
const reply = (quoteHtml?: string) => act(() => executeEvent('openNewThreadMessageModal', { quoteHtml }))
const closeComposer = async () => {
  fireEvent.click(screen.getByText('Post Message').parentElement!.querySelector('img')!)
  await waitFor(() => expect(screen.queryByText('Post Message')).toBeNull())
}
const storeDraft = (value: string, fields: Record<string, any> = {}) =>
  saveComposeDraft(address, key, {
    draftId: 'd1', fromName: 'me', toName: 'Builders', subject: '', value, aliasValue: '', showAlias: false, showBCC: false,
    bccNames: [], updatedAt: 1, kind: 'thread', groupId: '7', groupName: 'Builders', threadId, ...fields,
  })

function mount() {
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <NewThread isMessage groupInfo={GROUP} currentThread={THREAD} members={{ me: { publicKey: 'key' } }} />
      </HubThemeProvider>
    </Provider>
  )
}
const GROUP = { id: 7, name: 'Builders' }
const THREAD = { threadId, threadData: { title: 'Plans' } }

beforeEach(() => {
  localStorage.clear()
  store.dispatch(addUser({ name: 'me', address } as any))
})

describe('Reply in a group thread', () => {
  it('stores no draft for an unanswered quote, so the next reply gets its own', async () => {
    mount()
    reply(quoteA)
    await screen.findByText('Post Message')
    expect(text()).toContain('alice wrote:')
    await wait(500)
    expect(drafts()).toEqual({})
    await closeComposer()

    reply(quoteB)
    await screen.findByText('Post Message')
    await wait(50)
    expect(text()).toContain('Who has the keys?')
    expect(text()).not.toContain('alice wrote:')
  })

  it('stores the answer, and an answer deleted again leaves no draft', async () => {
    mount()
    reply(quoteA)
    await screen.findByText('Post Message')
    act(() => void editor().insertText(text().length - 1, 'Friday is fine', 'user'))
    await waitFor(() => expect(drafts()[key]?.value).toContain('Friday is fine'))
    act(() => void editor().deleteText(text().length - 1 - 'Friday is fine'.length, 'Friday is fine'.length, 'user'))
    await waitFor(() => expect(drafts()).toEqual({}))
  })

  it('adds the new quote after a stored draft, and stores that only once something is written', async () => {
    storeDraft('<p>Notes for later</p>')
    mount()
    reply(quoteB)
    await screen.findByText('Post Message')
    await waitFor(() => expect(text()).toContain('Notes for later'))
    expect(text().indexOf('Who has the keys?')).toBeGreaterThan(text().indexOf('Notes for later'))
    await wait(500)
    expect(drafts()[key].value).toBe('<p>Notes for later</p>')
    act(() => void editor().insertText(text().length - 1, 'I do', 'user'))
    await waitFor(() => expect(drafts()[key].value).toContain('I do'))
    expect(drafts()[key].value).toContain('Notes for later')
  })

  it('opens a stored draft as it is without a quote', async () => {
    storeDraft('<p>Notes for later</p>')
    mount()
    reply()
    await screen.findByText('Post Message')
    await waitFor(() => expect(text().trim()).toBe('Notes for later'))
  })
})

describe('a post the browser has no room for', () => {
  it('is not closed without asking', async () => {
    mount()
    reply()
    await screen.findByText('Post Message')
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      act(() => void editor().insertText(0, 'A long story', 'user'))
      const close = () => fireEvent.click(screen.getByText('Post Message').parentElement!.querySelector('img')!)
      close()
      fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }))
      expect(text()).toContain('A long story')
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep editing' })).toBeNull())
      close()
      fireEvent.click(await screen.findByRole('button', { name: 'Close anyway' }))
      await waitFor(() => expect(screen.queryByText('Post Message')).toBeNull())
    } finally {
      full.mockRestore()
    }
  })
})

describe('a stored post', () => {
  it('stays as it is when it is opened and closed untouched', async () => {
    const files = [{ name: 'a.pdf', size: 3, type: null }]
    storeDraft('<p>See the plan</p>', { attachments: files })
    const before = JSON.stringify(drafts())
    mount()
    reply()
    await screen.findByText('Post Message')
    await wait(500)
    await closeComposer()
    expect(JSON.stringify(drafts())).toBe(before)
  })

  it('is kept until Hub has published it', async () => {
    mount()
    reply()
    await screen.findByText('Post Message')
    act(() => void editor().insertText(0, 'Straight away', 'user'))
    fireEvent.keyDown(document.querySelector('.ql-editor')!, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(screen.queryByText('Post Message')).toBeNull())
    expect(drafts()[key].value).toContain('Straight away')
  })
})

describe('threadDraftWithQuote', () => {
  const draft = (value: string, fields: Record<string, any> = {}) => ({ value, ...fields }) as any

  it('replaces an earlier quote that was stored without an answer', () => {
    expect(threadDraftWithQuote(draft(quoteA), quoteB)).toBe(quoteB)
  })
  it('keeps everything the user wrote, also inside the quote', () => {
    const answered = `${quoteA}<p>Friday is fine</p>`
    expect(threadDraftWithQuote(draft(answered), quoteB)).toBe(`${answered}${quoteB}`)
    const inside = quoteA.replace('cake?', 'cake? Yes!')
    expect(threadDraftWithQuote(draft(inside, { written: true }), quoteB)).toBe(`${inside}${quoteB}`)
    const image = `${quoteA}<p><img src="data:image/png;base64,AA"></p>`
    expect(threadDraftWithQuote(draft(image), quoteB)).toBe(`${image}${quoteB}`)
  })
  it('does not repeat a quote the draft already has', () => {
    const answered = `${quoteA.replace(/&quot;/g, '"').replace('bring  cake', 'bring cake')}<p>Friday is fine</p>`
    expect(threadDraftWithQuote(draft(answered), quoteA)).toBe(answered)
    expect(threadDraftWithQuote(draft(answered), '')).toBe(answered)
  })
})
