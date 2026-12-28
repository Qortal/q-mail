import { describe, expect, it, vi } from 'vitest'
import {
  COMPOSE_DRAFTS_CHANGED_EVENT,
  composeDraftKey,
  deleteComposeDraft,
  draftScopeOf,
  draftSnippet,
  extraDraftKey,
  getComposeDraftsStorageKey,
  hasComposerContent,
  isDraftKeyFor,
  listComposeDrafts,
  readComposeDrafts,
  saveComposeDraft,
  sanitizeComposeDraft,
  subscribeToComposeDrafts,
  threadDraftKey,
} from './composeDrafts'
import { describeDraftTarget } from './DraftsMailbox'

const address = 'QADDR'

const base = {
  draftId: 'id',
  fromName: 'Me',
  toName: 'You',
  subject: 'S',
  value: '<p>hello <b>world</b></p>',
  aliasValue: '',
  showAlias: false,
  showBCC: false,
  bccNames: [],
  updatedAt: 10,
}

describe('composeDrafts storage', () => {
  it('keeps the original key and reads the original shape', () => {
    expect(getComposeDraftsStorageKey(address)).toBe('qmail_compose_drafts_QADDR')
    localStorage.setItem('qmail_compose_drafts_QADDR', JSON.stringify({ 'me::you': base }))
    expect(readComposeDrafts(address)).toEqual({ 'me::you': base })
  })

  it('drops entries without from/to and ignores junk', () => {
    localStorage.setItem(
      'qmail_compose_drafts_QADDR',
      JSON.stringify({ ok: base, bad: { subject: 'x' }, worse: 'string', list: [1] })
    )
    expect(Object.keys(readComposeDrafts(address))).toEqual(['ok'])
    localStorage.setItem('qmail_compose_drafts_QADDR', 'not json')
    expect(readComposeDrafts(address)).toEqual({})
  })

  it('keys: new mail, reply and thread post are distinct', () => {
    expect(composeDraftKey(' Me', 'YOU ')).toBe('me::you')
    expect(composeDraftKey('Me', 'You', 'abc')).toBe('me::you::reply:abc')
    expect(composeDraftKey('Me', 'You', 'abc', true)).toBe('me::you::replyall:abc')
    expect(composeDraftKey('Me', 'You', null, true)).toBe('me::you')
    expect(threadDraftKey(12, null)).toBe('thread::12::new')
    expect(threadDraftKey('12', 'qortal_qmail_thread_group12_tok')).toBe('thread::12::qortal_qmail_thread_group12_tok')
  })

  it('one more draft for the same key has its own, and still knows the reply it answers', () => {
    const reply = composeDraftKey('Me', 'You', 'abc', true)
    const extra = extraDraftKey(reply, 'x1')
    expect(extra).toBe('me::you::replyall:abc::copy:x1')
    expect(isDraftKeyFor(extra, reply)).toBe(true)
    expect(isDraftKeyFor(reply, reply)).toBe(true)
    expect(isDraftKeyFor(extra, 'me::you')).toBe(false)
    expect(isDraftKeyFor(null, reply)).toBe(false)
    localStorage.setItem('qmail_compose_drafts_QADDR', JSON.stringify({ [extra]: base }))
    expect(readComposeDrafts(address)[extra]).toMatchObject({ replyTo: { id: 'abc', user: 'You' }, replyAll: true })
  })

  it('round-trips the additive fields and strips unknown ones', () => {
    const draft = sanitizeComposeDraft({
      ...base,
      kind: 'thread',
      attachments: [{ name: 'a.png', size: 12, type: 'image/png' }, { size: 1 }],
      replyTo: { id: 'm1', user: 'You', subject: 'Hi', createdAt: 5 },
      replyAll: true,
      groupId: ' 7 ',
      groupName: 'G',
      threadId: 't1',
      threadTitle: 'T',
      somethingElse: 1,
    })
    expect(draft).toEqual({
      ...base,
      kind: 'thread',
      attachments: [{ name: 'a.png', size: 12, type: 'image/png' }],
      replyTo: { id: 'm1', user: 'You', subject: 'Hi', createdAt: 5 },
      replyAll: true,
      groupId: '7',
      groupName: 'G',
      threadId: 't1',
      threadTitle: 'T',
    })
    expect(sanitizeComposeDraft(base)).toEqual(base)
    expect(sanitizeComposeDraft({ ...base, replyTo: null })?.replyTo).toBeNull()
  })

  it('round-trips Cc chips and drops broken ones', () => {
    const carl = { name: 'Carl', publicKey: 'pk', address: 'QC' }
    const draft = sanitizeComposeDraft({
      ...base,
      showCC: true,
      ccNames: [carl, { name: 'NoKey', address: 'QX' }, null, { ...carl, extra: 1 }],
    })
    expect(draft?.ccNames).toEqual([carl, carl])
    expect(draft?.showCC).toBe(true)
    expect(sanitizeComposeDraft({ ...base, ccNames: [{ name: 'x' }] })).toEqual(base)
  })

  it('saves, lists newest first, deletes, and announces every change', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToComposeDrafts(listener)
    saveComposeDraft(address, 'me::a', { ...base, toName: 'A', updatedAt: 1 })
    saveComposeDraft(address, 'me::b', { ...base, toName: 'B', updatedAt: 3 })
    saveComposeDraft(address, 'thread::1::new', { ...base, toName: 'G', kind: 'thread', updatedAt: 2 })
    expect(listComposeDrafts(address).map(item => item.key)).toEqual(['me::b', 'thread::1::new', 'me::a'])
    expect(listener).toHaveBeenCalledTimes(3)
    expect(deleteComposeDraft(address, 'me::a')).toBe(true)
    expect(deleteComposeDraft(address, 'me::a')).toBe(false)
    expect(deleteComposeDraft(address, '')).toBe(false)
    expect(listComposeDrafts(address)).toHaveLength(2)
    unsubscribe()
    window.dispatchEvent(new CustomEvent(COMPOSE_DRAFTS_CHANGED_EVENT))
    expect(listener).toHaveBeenCalledTimes(4)
  })

  it('makes a short text snippet from the HTML body', () => {
    expect(draftSnippet('<p>hello <b>world</b></p><p>&amp; more</p>')).toBe('hello world & more')
    expect(draftSnippet('x'.repeat(200), 10)).toBe('xxxxxxxxxx…')
    expect(draftSnippet(undefined)).toBe('')
  })
})

describe('drafts after the original app rewrites the map', () => {
  // The original keeps only these ten fields of every entry when it saves.
  const originalRewrite = () => {
    const key = getComposeDraftsStorageKey(address)
    const parsed = JSON.parse(localStorage.getItem(key) || '{}')
    const rewritten: Record<string, any> = {}
    Object.entries(parsed).forEach(([k, d]: [string, any]) => {
      rewritten[k] = {
        draftId: d.draftId,
        fromName: d.fromName,
        toName: d.toName,
        subject: d.subject,
        value: d.value,
        aliasValue: d.aliasValue,
        showAlias: d.showAlias,
        showBCC: d.showBCC,
        bccNames: d.bccNames,
        updatedAt: d.updatedAt,
      }
    })
    localStorage.setItem(key, JSON.stringify(rewritten))
  }

  it('keeps thread posts as thread posts and replies as replies, rebuilt from the key', () => {
    const threadId = 'qortal_qmail_thread_group7_tok1'
    saveComposeDraft(address, threadDraftKey('7', threadId), {
      ...base,
      toName: 'Qortal Devs',
      kind: 'thread',
      groupId: '7',
      groupName: 'Qortal Devs',
      threadId,
      threadTitle: 'Roadmap',
    })
    saveComposeDraft(address, threadDraftKey('7', null), {
      ...base,
      toName: 'Qortal Devs',
      subject: 'New idea',
      kind: 'thread',
      groupId: '7',
      groupName: 'Qortal Devs',
      threadId: null,
      threadTitle: 'New idea',
    })
    saveComposeDraft(address, composeDraftKey('Me', 'bob', 'mail-1'), {
      ...base,
      toName: 'bob',
      replyTo: { id: 'mail-1', user: 'bob' },
    })
    originalRewrite()
    const drafts = readComposeDrafts(address)
    const post = drafts[threadDraftKey('7', threadId)]
    expect(post).toMatchObject({ kind: 'thread', groupId: '7', groupName: 'Qortal Devs', threadId })
    expect(describeDraftTarget(post)).toBe('Post in Qortal Devs')
    const fresh = drafts[threadDraftKey('7', null)]
    expect(fresh).toMatchObject({ kind: 'thread', groupId: '7', threadId: null, threadTitle: 'New idea' })
    expect(describeDraftTarget(fresh)).toBe('New thread in Qortal Devs')
    const reply = drafts[composeDraftKey('Me', 'bob', 'mail-1')]
    expect(reply.replyTo).toEqual({ id: 'mail-1', user: 'bob' })
    expect(reply.replyAll).toBeUndefined()
    expect(describeDraftTarget(reply)).toBe('Reply to bob')
  })

  it('keeps a Reply all draft as Reply all, rebuilt from its own key', () => {
    saveComposeDraft(address, composeDraftKey('Me', 'bob', 'mail-2', true), {
      ...base,
      toName: 'bob',
      replyTo: { id: 'mail-2', user: 'bob' },
      replyAll: true,
    })
    originalRewrite()
    const replyAll = readComposeDrafts(address)[composeDraftKey('Me', 'bob', 'mail-2', true)]
    expect(replyAll).toMatchObject({ replyTo: { id: 'mail-2', user: 'bob' }, replyAll: true })
    expect(describeDraftTarget(replyAll)).toBe('Reply all to bob')
  })

  it('leaves a plain mail draft as mail', () => {
    saveComposeDraft(address, composeDraftKey('thread', 'bob'), { ...base, fromName: 'thread', toName: 'bob' })
    originalRewrite()
    const draft = readComposeDrafts(address)[composeDraftKey('thread', 'bob')]
    expect(draft.kind).toBeUndefined()
    expect(draft.replyTo).toBeUndefined()
  })
})

describe('hasComposerContent (what makes a draft and a Discard warning)', () => {
  const textOf = (html: string) => html.replace(/<[^>]*>/g, '')
  const quote = '<p><br></p><p>On 1 Oct, Ali wrote:</p><blockquote>hi</blockquote>'
  const opened = {
    subject: 'Re: hi',
    initialSubject: 'Re: hi',
    value: quote,
    initialValue: quote,
    aliasValue: '',
    attachmentCount: 0,
    bccNames: [],
    ccNames: [{ name: 'Carl' }, { name: 'Dana' }],
    initialCcNames: ['Carl', 'Dana'],
    textOf,
  }

  it('a freshly opened Reply all (quote, Re: subject, auto Cc) is not content', () => {
    expect(hasComposerContent(opened)).toBe(false)
    expect(hasComposerContent({ ...opened, ccNames: [{ name: 'dana' }, { name: 'carl' }] })).toBe(false)
  })

  it('typing, a new subject, changing Cc, Bcc, an alias or a file is content', () => {
    expect(hasComposerContent({ ...opened, value: `<p>Thanks!</p>${quote.slice(11)}` })).toBe(true)
    expect(hasComposerContent({ ...opened, subject: 'Re: hi again' })).toBe(true)
    expect(hasComposerContent({ ...opened, ccNames: [{ name: 'Carl' }] })).toBe(true)
    expect(hasComposerContent({ ...opened, ccNames: [...opened.ccNames, { name: 'Eve' }] })).toBe(true)
    expect(hasComposerContent({ ...opened, bccNames: [{ name: 'Eve' }] })).toBe(true)
    expect(hasComposerContent({ ...opened, aliasValue: 'box' })).toBe(true)
    expect(hasComposerContent({ ...opened, attachmentCount: 1 })).toBe(true)
  })

  it('a pasted picture is content without any text, one that was there already is not', () => {
    const picture = '<p><img src="data:image/png;base64,AAAA"></p>'
    expect(hasComposerContent({ ...opened, value: picture, initialValue: '<p><br></p>' })).toBe(true)
    expect(hasComposerContent({ ...opened, value: `${picture}<p><br></p>`, initialValue: picture })).toBe(false)
  })

  it('an emptied body or a cleared subject is nothing to keep', () => {
    expect(hasComposerContent({ ...opened, value: '<p><br></p>' })).toBe(false)
    expect(hasComposerContent({ ...opened, subject: '  ' })).toBe(false)
    // Removing every auto Cc is not something written either.
    expect(hasComposerContent({ ...opened, ccNames: [] })).toBe(false)
  })
})

describe('drafts written in a conversation', () => {
  it('keep their own place next to other mail to the same name', () => {
    expect(draftScopeOf('me::alice::conversation:["alice"]')).toBe('conversation:["alice"]')
    expect(draftScopeOf('me::alice')).toBe('')
    expect(draftScopeOf('me::alice::reply:msg1')).toBe('')
  })

  it('are no reply, whatever the topic is called, and keep who is still missing in Cc', () => {
    const key = 'me::alice::conversation:["alice"]:odd ::reply:x'
    saveComposeDraft(address, key, {
      draftId: 'd', fromName: 'me', toName: 'alice', subject: 's', value: '<p>v</p>', aliasValue: '', showAlias: false,
      showBCC: false, bccNames: [], updatedAt: 1, ccPending: ['bob', '', 7 as any],
    })
    const draft = readComposeDrafts(address)[key]
    expect(draft.replyTo).toBeUndefined()
    expect(draft.ccPending).toEqual(['bob'])
    deleteComposeDraft(address, key)
  })
})

describe('a draft that gets another key', () => {
  it('moves in one write, so it need not fit twice', () => {
    localStorage.clear()
    const draft = { ...base, value: 'x'.repeat(6000) }
    saveComposeDraft('Qme', 'me::bob', draft)
    const real = Storage.prototype.setItem
    const small = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value.length > 10_000) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, key, value)
    })
    try {
      expect(saveComposeDraft('Qme', 'me::carol', draft, 'me::bob')).toBe(true)
      // One that fits nowhere leaves the old one as it was.
      expect(saveComposeDraft('Qme', 'me::dave', { ...draft, value: 'x'.repeat(20_000) }, 'me::carol')).toBe(false)
    } finally {
      small.mockRestore()
    }
    expect(Object.keys(readComposeDrafts('Qme'))).toEqual(['me::carol'])
  })
})
