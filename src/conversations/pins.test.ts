import { describe, expect, it } from 'vitest'
import { lockedPinMessages, PIN_MESSAGES, pinnedFirst, pinnedTopicKeys, refreshPins, togglePin } from './pins'

/** Messages oldest first: "key:topic", or just "key" while locked. */
const source = (...list: string[]) => {
  const pairs = list.map(item => item.split(':'))
  return {
    messages: pairs.map(([key, topic]) => ({ key, status: topic ? 'loaded' : null })) as any[],
    topicOf: new Map(pairs.filter(([, topic]) => topic) as Array<[string, string]>),
  }
}
const topics = (...keys: string[]) => keys.map(key => ({ key, label: key, count: 1, latestAt: 0 }))

describe('pinned topics', () => {
  it('pins in front of earlier pins and lets go again', () => {
    const mail = source('1:a', '2:b', '3:a')
    const one = togglePin([], mail, 'b')
    const two = togglePin(one, mail, 'a')
    expect(two).toEqual([['3', '1'], ['2']])
    expect(pinnedTopicKeys(mail, two)).toEqual(['a', 'b'])
    expect(pinnedFirst(topics('c', 'b', 'a'), ['a', 'b']).map(topic => topic.key)).toEqual(['a', 'b', 'c'])
    expect(togglePin(two, mail, 'a')).toEqual([['2']])
  })

  it('leaves the pins of other conversations alone', () => {
    const elsewhere = [['x1', 'x2']]
    const mail = source('1:a')
    expect(pinnedTopicKeys(mail, elsewhere)).toEqual([])
    expect(togglePin(togglePin(elsewhere, mail, 'a'), mail, 'a')).toEqual(elsewhere)
    expect(refreshPins(elsewhere, mail)).toBe(elsewhere)
    expect(lockedPinMessages(mail, elsewhere, null)).toEqual([])
  })

  it('follows the topic to newer mail, once, and keeps what it can', () => {
    const mail = source('1:a', '2:b', '3:a', '4:a')
    const next = refreshPins([['3', 'gone']], mail)
    expect(next).toEqual([['4', '3', '1', 'gone']])
    expect(refreshPins(next, mail)).toBe(next)
    // Another tab that doesn't know the newest message yet changes nothing.
    expect(refreshPins(next, source('1:a', '2:b', '3:a'))).toBe(next)
    const long = source(...Array.from({ length: 30 }, (_, i) => `${i}:a`))
    expect(refreshPins([['0']], long)[0]).toHaveLength(PIN_MESSAGES)
  })

  it('two pins that turn out to be one topic count once and go together', () => {
    const mail = source('1:a', '2:a')
    expect(pinnedTopicKeys(mail, [['1'], ['2']])).toEqual(['a'])
    expect(togglePin([['1'], ['2']], mail, 'a')).toEqual([])
  })

  it('asks for one locked message per pin, and for the rest once its topic is open', () => {
    const pins = [['3', '2', '1']]
    const keys = (mail: ReturnType<typeof source>, open: string | null) => lockedPinMessages(mail, pins, open).map(message => message.key)
    expect(keys(source('1', '2', '3'), null)).toEqual(['3'])
    expect(keys(source('1', '2', '3:a'), null)).toEqual([])
    expect(keys(source('1', '2', '3:a'), 'a')).toEqual(['2', '1'])
    const failed = source('1', '2', '3')
    failed.messages[2].status = 'unavailable'
    expect(keys(failed, null)).toEqual(['2'])
    failed.messages[2].status = 'loading'
    expect(keys(failed, null)).toEqual([])
  })

  it('stays with its topic while a reply with a subject of its own waits for the mail it answers', () => {
    const mail = (...list: string[]) => {
      const made = source(...list)
      made.messages.find(message => message.key === 'b2').parentKey = 'b1'
      return made
    }
    const pins = [['b2', 'b1']]
    expect(refreshPins(pins, mail('t1:trip', 'b1', 'b2:trip', 't2:trip'))).toBe(pins)
    const next = refreshPins(pins, mail('t1:trip', 'b1:budget', 'b2:budget', 't2:trip', 'b3:budget'))
    expect(next).toEqual([['b3', 'b2', 'b1']])
  })

  it('two tabs that each know one mail the other lacks come to rest', () => {
    const shared = Array.from({ length: 12 }, (_, i) => `${i}:a`)
    const tabs = [source(...shared, 'x:a'), source(...shared, 'y:a')]
    let pins = [['11']]
    let writes = 0
    for (let turn = 0; turn < 20; turn += 1) {
      const next = refreshPins(pins, tabs[turn % 2])
      if (next !== pins) writes += 1
      pins = next
    }
    expect(writes).toBe(2)
  })

  it('does not follow a reply that only seems to be in its topic until what it answers is read', () => {
    const mail = (first: string, reply: string) => {
      const made = source(first, 'b1:budget', reply)
      made.messages.find(message => message.key === 'x').parentKey = 't1'
      return made
    }
    const pins = [['b1']]
    expect(refreshPins(pins, mail('t1', 'x:budget'))).toBe(pins)
    expect(refreshPins(pins, mail('t1:trip', 'x:trip'))).toBe(pins)
  })
})
