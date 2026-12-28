import { describe, expect, it } from 'vitest'
import { buildForwardHtml, quoteLinesToHtml } from '../utils/mailCompose'
import { toQuill1Html } from '../components/common/TextEditor/quillHtml'
import { splitQuotedHtml } from './quotes'

const reply = '<p>Sounds <strong>good</strong> to me.</p>'
const untouched = (html: string) => expect(splitQuotedHtml(html)).toEqual({ visible: html, quoted: '' })

/** What Q-Mail 3.1.0 appended to a reply when it was sent. */
const quote310 =
  '<p><br /></p><blockquote data-qmail-quote="true"><p>On 2026-03-26 18:02:11, Alice Wonder wrote:</p><p>Shall we meet on Friday?<br />Or later?</p></blockquote>'
/** What Q-Mail+ 1.0.0 put in the editor under the text (its buildReplyQuoteHtml). */
const quotePlus100 = (lines: string[]) =>
  `<p>On 2026-10-04 09:12:33, Marcus O&#39;Neil wrote:</p>${quoteLinesToHtml(lines)}`

describe('quoted history', () => {
  it('splits a 3.1.0 reply', () => {
    const { visible, quoted } = splitQuotedHtml(reply + quote310)
    expect(visible).toBe(reply)
    expect(quoted).toContain('Shall we meet on Friday?')
    expect(quoted).toContain('On 2026-03-26 18:02:11, Alice Wonder wrote:')
  })

  it('splits a Q-Mail+ 1.0.0 reply, blank quoted lines included', () => {
    const { visible, quoted } = splitQuotedHtml(`${reply}<p><br></p>${quotePlus100(['Hi,', '', 'See <this>'])}`)
    expect(visible).toBe(reply)
    expect(quoted).toBe(
      "<p>On 2026-10-04 09:12:33, Marcus O'Neil wrote:</p><blockquote>Hi,</blockquote><blockquote><br></blockquote><blockquote>See &lt;this&gt;</blockquote>"
    )
  })

  it('still finds it after the clean-up every body gets before display', () => {
    const { visible, quoted } = splitQuotedHtml(toQuill1Html(`${reply}${quotePlus100(['Hi'])}`))
    expect(visible).toContain('Sounds')
    expect(visible).not.toContain('wrote:')
    expect(quoted).toContain('Hi')
  })

  it('keeps what was written below or between the quoted lines', () => {
    const html = `${reply}${quotePlus100(['One question'])}<p>My answer below it</p><blockquote>rest of the quote</blockquote>`
    const { visible, quoted } = splitQuotedHtml(html)
    expect(visible).toBe(`${reply}<p>My answer below it</p><blockquote>rest of the quote</blockquote>`)
    expect(quoted).toContain('One question')
  })

  it('keeps a blockquote the writer made', () => {
    untouched('<p>As the docs say:</p><blockquote>Keep it simple</blockquote><p>I agree.</p>')
  })

  it('keeps an "X wrote:" line that is not exactly the quote line', () => {
    untouched('<p>On Monday, Alice wrote:</p><blockquote>Hello</blockquote>')
    untouched('<p>Look: On 2026-10-04 09:12:33, Alice wrote:</p><blockquote>Hello</blockquote>')
    untouched('<p>On 2026-10-04 09:12:33, Alice wrote:</p><p>and I forgot what</p>')
  })

  it('never hides a forwarded message, in either form it was sent', () => {
    untouched(buildForwardHtml({ from: 'Alice', sentAt: '2026-10-04 09:12:33', subject: 'Plans', to: 'Bob' }, ['On 2026-10-01 08:00:00, Bob wrote:', 'Hi']))
    // 3.x forwarded the original HTML as it was, with any quote inside it.
    untouched(
      `<p>See below</p><p>---------- Forwarded message ---------</p><p>From: Alice</p><p>Subject: Plans</p><p>To: Bob</p><p><br></p><p><br></p>${reply}${quote310}`
    )
  })

  it('shows the whole mail when only the quote is left', () => {
    untouched(`<p><br></p>${quotePlus100(['Hi'])}`)
    untouched(quote310)
  })

  it('counts a picture as something written', () => {
    const { visible, quoted } = splitQuotedHtml(`<p><img src="qortal://x"></p>${quote310}`)
    expect(visible).toContain('<img')
    expect(quoted).toContain('wrote:')
  })

  it('leaves mail without quotes, and other values, as they are', () => {
    untouched(reply)
    untouched('')
    expect(splitQuotedHtml(undefined)).toEqual({ visible: '', quoted: '' })
  })
})
