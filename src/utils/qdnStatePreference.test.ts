import { beforeEach, describe, expect, it } from 'vitest'
import { readAutoApplyQdnState, writeAutoApplyQdnState } from './qdnStatePreference'

describe('readAutoApplyQdnState', () => {
  beforeEach(() => window.localStorage.clear())

  it('is on by default for an account that never set it', () => {
    expect(readAutoApplyQdnState('QAddress1')).toBe(true)
  })

  it('keeps an account switched off, including a 3.x setting under the same key', () => {
    window.localStorage.setItem('qmail_auto_apply_qdn_state_qaddress1', 'false')
    expect(readAutoApplyQdnState('QAddress1')).toBe(false)
  })

  it('reads back what Settings writes', () => {
    writeAutoApplyQdnState('QAddress1', false)
    expect(readAutoApplyQdnState('qaddress1')).toBe(false)
    writeAutoApplyQdnState('QAddress1', true)
    expect(readAutoApplyQdnState('QAddress1')).toBe(true)
  })

  it('is off with no signed-in account', () => {
    expect(readAutoApplyQdnState('')).toBe(false)
    expect(readAutoApplyQdnState(null)).toBe(false)
  })
})
