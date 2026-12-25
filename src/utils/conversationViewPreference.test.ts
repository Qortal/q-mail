import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  conversationViewStorageKey,
  readConversationView,
  resetConversationViewSession,
  useConversationView,
  writeConversationView,
} from './conversationViewPreference'

describe('the conversation view setting', () => {
  beforeEach(() => resetConversationViewSession())

  it('is off by default, per account, and stored only while on', () => {
    expect(readConversationView('QA')).toBe(false)
    writeConversationView('QA', true)
    expect(localStorage.getItem('qmail_conversation_view_QA')).toBe('true')
    expect(readConversationView('QA')).toBe(true)
    expect(readConversationView('QB')).toBe(false)
    writeConversationView('QA', false)
    expect(Object.keys(localStorage)).toEqual([])
    expect(readConversationView('QA')).toBe(false)
  })

  it('without an account it is off and nothing is stored', () => {
    expect(conversationViewStorageKey(' ')).toBe('')
    writeConversationView(undefined, true)
    expect(readConversationView(undefined)).toBe(false)
    expect(Object.keys(localStorage)).toEqual([])
  })

  it('follows a change at once, and another account from its first render', () => {
    const seen: boolean[] = []
    const { result, rerender } = renderHook(
      ({ address }) => {
        const on = useConversationView(address)
        seen.push(on)
        return on
      },
      { initialProps: { address: 'QA' } }
    )
    act(() => writeConversationView('QA', true))
    expect(result.current).toBe(true)
    seen.length = 0
    rerender({ address: 'QB' })
    expect(seen).not.toContain(true)
  })

  it('holds the choice for the session when storage is blocked', () => {
    const blocked = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    }
    const spies = (['getItem', 'setItem', 'removeItem'] as const).map(name => vi.spyOn(Storage.prototype, name).mockImplementation(blocked))
    try {
      const { result } = renderHook(() => useConversationView('QA'))
      expect(result.current).toBe(false)
      act(() => writeConversationView('QA', true))
      expect(result.current).toBe(true)
      act(() => writeConversationView('QA', false))
      expect(result.current).toBe(false)
    } finally {
      spies.forEach(spy => spy.mockRestore())
    }
  })
})
