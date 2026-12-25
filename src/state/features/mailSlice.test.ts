import { describe, expect, it } from 'vitest'
import { configureStore } from '@reduxjs/toolkit'
import mailReducer, { upsertMessages } from './mailSlice'

const row = (id: string, user = 'bob') => ({ id, user, createdAt: 1 })

describe('upsertMessages', () => {
  it('adds new mail at the end, replaces known mail in place, and keeps one row per id', () => {
    const store = configureStore({ reducer: { mail: mailReducer } })
    store.dispatch(upsertMessages([row('a'), row('b')]))
    store.dispatch(upsertMessages([row('c'), row('a', 'carol'), row('c', 'dave')]))
    expect(store.getState().mail.mailMessages).toEqual([row('a', 'carol'), row('b'), row('c', 'dave')])
  })

  it('adds a whole large index without scanning the list for each message', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => row(`m${i}`))
    let reads = 0
    const counted = rows.map(item => Object.defineProperty({ ...item }, 'id', { enumerable: true, configurable: true, get: () => (reads += 1, item.id) }))
    const state = mailReducer(mailReducer(undefined, { type: 'init' }), upsertMessages(counted))
    expect(state.mailMessages).toHaveLength(5000)
    expect(reads).toBeLessThan(50000)
  })
})
