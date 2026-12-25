import { describe, expect, it } from 'vitest'
import { conversationKey, conversationLabel, SELF_CONVERSATION_KEY } from './participants'
import { messageKey, participantsOf, type BodyEntry, type MailRow } from './messages'
import { createConversationIndexer, filterConversations, type ConversationIndex } from './conversationIndex'
import { dayLabel, listTime } from './dates'

const ME = 'Me Myself'
const own = new Set(['me myself', 'my shop'])
const id = (recipient: string, sendId: string, suffix = 'AbCd12') => `_mail_qortal_qmail_${recipient.slice(0, 20)}_${suffix}_mail_${sendId}`
const row = (user: string, recipient: string, sendId: string, createdAt: number): MailRow => ({ user, id: id(recipient, sendId), createdAt })
const reference = (user: string, identifier: string) => ({ reference: { identifier, name: user, service: 'MAIL_PRIVATE' } })
const mail = (subject: string, fields: Record<string, unknown> = {}) => ({ subject, version: 1, attachments: [], generalData: { thread: [], threadV2: [] }, ...fields })

const build = (inboxRows: MailRow[], sentRows: MailRow[], bodies: Record<string, any> = {}, indexer = createConversationIndexer()): ConversationIndex =>
  indexer.update({
    inboxRows,
    sentRows,
    ownNames: own,
    bodyOf: r => (bodies[r.id] === undefined ? undefined : bodies[r.id].status ? (bodies[r.id] as BodyEntry) : { status: 'loaded', message: bodies[r.id] }),
  })
const people = (index: ConversationIndex) => index.conversations.map(c => c.participants)

describe('conversation keys', () => {
  it('is the same for a person however the name is written', () => {
    expect(conversationKey(['Alice', ME], own)).toBe(conversationKey(['  alice ']))
  })
  it('is the sorted set of everyone but the user for a group', () => {
    expect(conversationKey(['Bob', 'Alice', ME, 'bob'], own)).toBe(conversationKey(['alice', 'BOB']))
    expect(conversationKey(['Alice', 'Bob'])).not.toBe(conversationKey(['Alice']))
  })
  it('does not mix up names that contain separators', () => {
    expect(conversationKey(['a, b'])).not.toBe(conversationKey(['a', 'b']))
    expect(conversationKey(['a","b'])).not.toBe(conversationKey(['a', 'b']))
  })
  it('has one key for mail to oneself', () => {
    expect(conversationKey([ME, 'My Shop'], own)).toBe(SELF_CONVERSATION_KEY)
  })
  it('labels long groups shortly', () => {
    expect(conversationLabel(['Alice'])).toBe('Alice')
    expect(conversationLabel(['Alice', 'Bob'])).toBe('Alice, Bob')
    expect(conversationLabel(['Alice', 'Bob', 'Cid', 'Dee'])).toBe('Alice, Bob +2')
  })
})

describe('building conversations', () => {
  it('merges received and sent mail in the order it was sent', () => {
    const index = build(
      [row('Alice', ME, 'r2', 300), row('Alice', ME, 'r1', 100), row('Bob', ME, 'b1', 50)],
      [row(ME, 'Alice', 's1', 200), row(ME, 'Alice', 's2', 400)]
    )
    expect(people(index)).toEqual([['Alice'], ['Bob']])
    expect(index.conversations[0].messages.map(m => [m.createdAt, m.mine])).toEqual([[100, false], [200, true], [300, false], [400, true]])
    expect(index.conversations[0].latest.createdAt).toBe(400)
  })

  it('shows one message for all copies of a mail, under its To and Cc names', () => {
    const copies = ['Alice', 'Bob', 'Carol'].map((name, i) => row(ME, name, 'same1', 100 + i))
    const body = mail('Trip', { recipient: 'Alice', to: ['Alice'], cc: ['Bob'] })
    const index = build([], copies, { [copies[0].id]: body })
    // Carol was in Bcc: never part of the conversation.
    expect(people(index)).toEqual([['Alice', 'Bob']])
    expect(index.conversations[0].messages).toHaveLength(1)
    expect(index.conversations[0].resolved).toBe(true)
  })

  it('does not trust a guess made from copies: one of them could be Bcc', () => {
    const copies = [row(ME, 'Alice', 'same1', 1), row(ME, 'Carol', 'same1', 2)]
    expect(build([], copies).conversations[0].resolved).toBe(false)
    expect(build([], [copies[0]]).conversations[0].resolved).toBe(true)
  })

  it('moves group mail from the sender to the group once it is decrypted', () => {
    const received = row('Alice', ME, 'g1', 100)
    const answer = row('Bob', ME, 'g2', 200)
    expect(people(build([received, answer], []))).toEqual([['Bob'], ['Alice']])
    const index = build([received, answer], [], {
      [received.id]: mail('Trip', { to: [ME], cc: ['Bob'] }),
      [answer.id]: mail('Re: Trip', { to: ['Alice'], cc: [ME] }),
    })
    expect(index.conversations).toHaveLength(1)
    expect([...index.conversations[0].participants].sort()).toEqual(['Alice', 'Bob'])
  })

  it('keeps a Bcc copy between the sender and the user', () => {
    const received = row('Alice', ME, 'x1', 1)
    expect(people(build([received], [], { [received.id]: mail('Hi', { recipient: ME, to: ['Bob'], cc: ['Carol'] }) }))).toEqual([['Alice']])
  })

  it('reads Q-Mail 3 mail, which has no To and Cc lists, as one to one', () => {
    const received = row('Alice', ME, 'x1', 1)
    const sent = row(ME, 'Alice', 'x2', 2)
    // `to` as text is added by the app when it opens such a mail.
    const index = build([received], [sent], { [received.id]: mail('Hi', { recipient: ME, to: ME }), [sent.id]: mail('Hi', { recipient: 'Alice' }) })
    expect(people(index)).toEqual([['Alice']])
  })

  it('puts mail between the own names in one conversation, once', () => {
    const toShop = row(ME, 'My Shop', 'o1', 5)
    const index = build([toShop], [toShop], { [toShop.id]: mail('Note', { to: ['My Shop'], cc: [] }) })
    expect(index.conversations.map(c => c.key)).toEqual([SELF_CONVERSATION_KEY])
    expect(index.conversations[0].messages).toHaveLength(1)
    expect(index.conversations[0].messages[0]).toMatchObject({ mine: true, inboxIds: [toShop.id] })
  })

  it('leaves out alias mail and deleted mail', () => {
    const alias = { user: ME, id: '_mail_qortal_qmail_helpdesk_mail_a1', createdAt: 5 }
    const gone = row(ME, 'Alice', 'd1', 6)
    expect(build([], [alias, gone], { [gone.id]: { status: 'deleted' } }).conversations).toEqual([])
  })

  it('uses the full name behind a shortened recipient', () => {
    const long = 'A name that is longer than twenty'
    const sent = row(ME, long, 'l1', 2)
    const input = { inboxRows: [row(long, ME, 'l0', 1)], sentRows: [sent], ownNames: own, bodyOf: () => undefined }
    expect(createConversationIndexer().update(input).conversations).toHaveLength(2)
    const nameOf = (prefix: string, suffix: string) => (prefix === long.slice(0, 20) && suffix === 'AbCd12' ? long : null)
    expect(createConversationIndexer().update({ ...input, nameOf }).conversations).toHaveLength(1)
  })

  it('does not let another publisher in on an identifier', () => {
    const real = row('Alice', ME, 'z1', 1)
    const copycat = { ...real, user: 'Mallory' }
    expect(messageKey('Alice', real.id)).not.toBe(messageKey('Mallory', real.id))
    expect(people(build([real, copycat], [])).flat().sort()).toEqual(['Alice', 'Mallory'])
  })
})

describe('topics', () => {
  const first = row('Alice', ME, 't1', 100)
  const second = row(ME, 'Alice', 't2', 200)
  const third = row('Alice', ME, 't3', 300)
  const topicsOf = (bodies: Record<string, any>) => {
    const [conversation] = build([first, third], [second], bodies).conversations
    return { labels: conversation.topics.map(t => [t.label, t.count]), topicOf: conversation.messages.map(m => conversation.topicOf.get(m.key)) }
  }

  it('groups by subject, whatever the prefixes', () => {
    expect(
      topicsOf({ [first.id]: mail('Plans'), [second.id]: mail('Re: plans', { recipient: 'Alice' }), [third.id]: mail('Lunch') })
    ).toEqual({ labels: [['Lunch', 1], ['Plans', 2]], topicOf: ['plans', 'plans', 'lunch'] })
  })

  it('prefers a reply reference over the subject', () => {
    const { labels } = topicsOf({
      [first.id]: mail('Plans'),
      [second.id]: mail('Friday instead?', { recipient: 'Alice', generalData: { threadV2: [reference('Alice', first.id)] } }),
      [third.id]: mail('Re: Friday instead?', { generalData: { threadV2: [reference('Alice', first.id), reference(ME, second.id)] } }),
    })
    expect(labels).toEqual([['Plans', 3]])
  })

  it('follows a reference to another recipient’s copy of the same mail', () => {
    // Bob answers the copy he got; the user holds a different one.
    const mine = row('Alice', ME, 'q1', 1)
    const bob = row('Bob', ME, 'q2', 2)
    const lists = { to: [ME], cc: ['Bob'] }
    const [group] = build([mine, bob], [], {
      [mine.id]: mail('Trip', lists),
      [bob.id]: mail('Hotels', { to: ['Alice'], cc: [ME], generalData: { threadV2: [reference('Alice', id('Bob', 'q1'))] } }),
    }).conversations
    expect(group.topics.map(t => [t.label, t.count])).toEqual([['Trip', 2]])
  })

  it('reads the embedded history of Q-Mail 3 and skips local read markers', () => {
    const { labels } = topicsOf({
      [first.id]: mail('Plans'),
      [second.id]: mail('Other words', {
        recipient: 'Alice',
        generalData: { threadV2: [{ data: { id: first.id, user: 'Alice', subject: 'Plans' } }, { data: { markedAsReadLocally: true } }, null] },
      }),
    })
    expect(labels).toEqual([['Plans', 2]])
  })

  it('uses the subject while the parent is elsewhere or unread, and survives a reference loop', () => {
    const elsewhere = mail('Re: Lunch', { generalData: { threadV2: [reference('Zed', id(ME, 'none'))] } })
    expect(topicsOf({ [third.id]: elsewhere }).labels).toEqual([['Lunch', 1]])
    const loop = {
      [first.id]: mail('One', { generalData: { threadV2: [reference('Alice', third.id)] } }),
      [third.id]: mail('Two', { generalData: { threadV2: [reference('Alice', first.id)] } }),
    }
    expect(topicsOf(loop).labels.reduce((sum, [, count]) => sum + (count as number), 0)).toBe(2)
  })

  it('has a "(no subject)" topic, and none for mail that is still locked', () => {
    expect(topicsOf({ [first.id]: mail('') })).toEqual({ labels: [['(no subject)', 1]], topicOf: ['', undefined, undefined] })
  })
})

describe('incremental updates', () => {
  it('gives the same result as building from nothing, and keeps what did not change', () => {
    const indexer = createConversationIndexer()
    const inbox = [row('Alice', ME, 'i1', 1), row('Bob', ME, 'i2', 2)]
    const sent = [row(ME, 'Bob', 'i3', 3)]
    const bodies: Record<string, any> = { [inbox[0].id]: mail('A'), [inbox[1].id]: mail('B') }
    const before = build(inbox, sent, bodies, indexer)
    expect(build([...inbox], [...sent], { ...bodies }, indexer)).toBe(before)

    const more = [row('Bob', ME, 'i4', 4), ...inbox]
    const allBodies = { ...bodies, [more[0].id]: mail('Re: B') }
    const after = build(more, sent, allBodies, indexer)
    expect(after).toEqual(build(more, sent, allBodies))
    const keyOf = (name: string) => conversationKey([name])
    expect(after.byKey.get(keyOf('Alice'))).toBe(before.byKey.get(keyOf('Alice')))
    expect(after.byKey.get(keyOf('Bob'))).not.toBe(before.byKey.get(keyOf('Bob')))
    expect(after.byKey.get(keyOf('Bob'))!.messages[0]).toBe(before.byKey.get(keyOf('Bob'))!.messages[0])
  })

  it('drops conversations whose mail was archived or deleted', () => {
    const indexer = createConversationIndexer()
    const inbox = [row('Alice', ME, 'i1', 1), row('Bob', ME, 'i2', 2)]
    build(inbox, [], {}, indexer)
    expect(people(build([inbox[1]], [], {}, indexer))).toEqual([['Bob']])
  })
})

describe('the name filter', () => {
  it('matches any participant, without case', () => {
    const { conversations } = build([row('Alice', ME, 'f1', 1), row('Bob', ME, 'f2', 2)], [])
    expect(filterConversations(conversations, ' ALI ').map(c => c.participants)).toEqual([['Alice']])
    expect(filterConversations(conversations, '')).toBe(conversations)
    expect(filterConversations(conversations, 'nobody')).toEqual([])
  })
})

describe('dates', () => {
  const now = new Date(2026, 7, 5, 15, 0).getTime() // Wednesday
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).getTime()
  it.each([
    [at(2026, 7, 5, 9, 5), 'Today', '09:05'],
    [at(2026, 7, 4, 23, 59), 'Yesterday', 'Yesterday'],
    [at(2026, 7, 2, 8, 0), 'Sunday 2 August', 'Sun'],
    [at(2026, 6, 2, 8, 0), 'Thursday 2 July', '2 Jul'],
    [at(2025, 6, 2, 8, 0), 'Wednesday 2 July 2025', '2 Jul 2025'],
    [0, '', ''],
    [9e15, '', ''],
  ])('%d reads %j and %j', (timestamp, day, short) => {
    expect(dayLabel(timestamp, now)).toBe(day)
    expect(listTime(timestamp, now)).toBe(short)
  })
})

describe('who a mail is with, when that is not plain', () => {
  const copy = (to: string, send: string, createdAt = 1, user = 'me') => ({ user, id: `_mail_qortal_qmail_${to.slice(0, 20)}_AbCd12_mail_${send}`, createdAt })
  const own = new Set(['me', 'shop'])
  const of = (copies: any[], body?: any, nameOf?: any) =>
    participantsOf({ copies, ownNames: own, nameOf, entry: body && { status: 'loaded', message: body } })

  it('does not trust a recipient name that may be cut', () => {
    const long = 'Support Team of Europe'
    expect(of([copy(long, 'a')])).toMatchObject({ resolved: false })
    expect(of([copy(long, 'a')], undefined, () => null)).toMatchObject({ resolved: false })
    expect(of([copy(long, 'a')], undefined, () => long)).toMatchObject({ participants: [long], resolved: true })
    expect(of([copy('alice', 'a')])).toMatchObject({ participants: ['alice'], resolved: true })
  })

  it('files old mail with a Bcc under its To, whichever copy is open', () => {
    const copies = [copy('alice', 'a', 1), copy('bob', 'a', 2)]
    expect(of(copies, { id: copies[1].id, recipient: 'bob' })).toMatchObject({ participants: ['alice'], resolved: true })
    expect(of(copies, { id: copies[0].id, recipient: 'alice' })).toMatchObject({ participants: ['alice'], resolved: true })
    const tied = [copy('alice', 'a', 1), copy('bob', 'a', 1)]
    expect(of(tied, { id: tied[1].id, recipient: 'bob' }).resolved).toBe(false)
  })

  it('keeps a Bcc copy between two when another own name is on the mail but has no copy here', () => {
    const body = { recipient: 'shop', to: ['me'], cc: ['carol'] }
    expect(of([copy('shop', 'a', 1, 'alice')], body)).toMatchObject({ participants: ['alice'], addressedTo: null })
    const both = [copy('shop', 'a', 1, 'alice'), copy('me', 'a', 1, 'alice')]
    expect(of(both, body)).toMatchObject({ participants: ['alice', 'carol'], addressedTo: { name: 'me', row: both[1] } })
  })
})
