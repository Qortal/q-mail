import { describe, expect, it } from 'vitest'
import { NO_SUBJECT_LABEL, stripSubject, subjectKey, topicLabel } from './subject'

describe('topic subjects', () => {
  it.each([
    ['Plans', 'Plans'],
    ['Re: Plans', 'Plans'],
    ['Re: Fwd: RE: Plans', 'Plans'],
    ['re:re:RE : Plans', 'Plans'],
    ['Fw: FWD: Plans', 'Plans'],
    ['AW: WG: Pläne', 'Pläne'], // German
    ['Odp: PD: Odp: Plany na lato', 'Plany na lato'], // Polish
    ['SV: Planer', 'Planer'],
    ['TR: RE: Projets', 'Projets'],
    ['Re[2]: Plans', 'Plans'],
    ['RE(3): Plans', 'Plans'],
    ['Re: [2] Plans', 'Plans'],
    ['[4] Re: Plans', 'Plans'],
    ['Re：Plans', 'Plans'],
    ['  Re:   Two   words \n here ', 'Two words here'],
  ])('%j is the topic %j', (subject, topic) => {
    expect(stripSubject(subject)).toBe(topic)
  })

  it('leaves words that only look like prefixes, and other brackets, alone', () => {
    expect(stripSubject('Review: chapter 2')).toBe('Review: chapter 2')
    expect(stripSubject('Regarding Re: Plans')).toBe('Regarding Re: Plans')
    expect(stripSubject('Q-Mail: Re-release')).toBe('Q-Mail: Re-release')
    expect(stripSubject('[Qortal] News')).toBe('[Qortal] News')
    expect(stripSubject('[2026] budget')).toBe('[2026] budget')
    expect(stripSubject('Trade offer')).toBe('Trade offer')
  })

  it('compares without case but shows the subject as written', () => {
    expect(subjectKey('RE: Holiday PLANS')).toBe(subjectKey('Fwd: holiday plans'))
    expect(topicLabel('RE: Holiday PLANS')).toBe('Holiday PLANS')
  })

  it('has one topic for mail without a subject', () => {
    for (const subject of ['', '   ', 'Re:', 'Re: Fwd: ', undefined, null, 42]) {
      expect(subjectKey(subject)).toBe('')
      expect(topicLabel(subject)).toBe(NO_SUBJECT_LABEL)
    }
  })
})
