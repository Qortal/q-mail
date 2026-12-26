import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readPinnedTopics, resetPinnedTopicsSession, usePinnedTopics, writePinnedTopics } from './pinnedTopics'

describe('the stored pins', () => {
  beforeEach(() => resetPinnedTopicsSession())

  it('are per account, and nothing is stored without any', () => {
    writePinnedTopics('QA', [['1']])
    expect(readPinnedTopics('QA')).toEqual([['1']])
    expect(readPinnedTopics('QB')).toEqual([])
    writePinnedTopics(undefined, [['1']])
    writePinnedTopics('QA', [])
    expect(Object.keys(localStorage)).toEqual([])
  })

  it('read odd content as far as it makes sense', () => {
    for (const [raw, pins] of [['{', []], ['{"a":1}', []], ['[["1",2,""],[],"x",null]', [['1']]]] as const) {
      localStorage.setItem('qmail_pinned_topics_QA', raw)
      expect(readPinnedTopics('QA')).toEqual(pins)
    }
  })

  it('show at once, also where storage is blocked', () => {
    const { result } = renderHook(() => usePinnedTopics('QA'))
    act(() => writePinnedTopics('QA', [['1']]))
    expect(result.current).toEqual([['1']])
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      act(() => writePinnedTopics('QA', [['2'], ['1']]))
      expect(result.current).toEqual([['2'], ['1']])
    } finally {
      spy.mockRestore()
    }
  })
})
