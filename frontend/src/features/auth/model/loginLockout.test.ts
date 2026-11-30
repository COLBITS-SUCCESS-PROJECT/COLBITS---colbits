/** Unit tests for the login lockout rules (NF-05, US33). */
import { describe, it, expect } from 'vitest'
import {
  clearFailures,
  lockedUntilOf,
  LOGIN_LOCKOUT_MINUTES,
  LOGIN_MAX_FAILED_ATTEMPTS,
  minutesLeft,
  recordFailure,
  type LockoutBook,
} from './loginLockout'

const NOW = 1_000_000
const MINUTE = 60_000
const USER = 'client@colbits.com'

function failTimes(times: number, start: LockoutBook = {}, at = NOW): LockoutBook {
  let book = start
  for (let i = 0; i < times; i += 1) book = recordFailure(book, USER, at)
  return book
}

describe('loginLockout', () => {
  it('does not lock before the 5th wrong password', () => {
    const book = failTimes(LOGIN_MAX_FAILED_ATTEMPTS - 1)

    expect(lockedUntilOf(book, USER, NOW)).toBeNull()
  })

  it('locks for 15 minutes on the 5th wrong password', () => {
    const book = failTimes(LOGIN_MAX_FAILED_ATTEMPTS)

    expect(lockedUntilOf(book, USER, NOW)).toBe(NOW + LOGIN_LOCKOUT_MINUTES * MINUTE)
  })

  it('unlocks when the 15 minutes have passed, and the next lock needs 5 new failures', () => {
    const locked = failTimes(LOGIN_MAX_FAILED_ATTEMPTS)
    const later = NOW + LOGIN_LOCKOUT_MINUTES * MINUTE

    expect(lockedUntilOf(locked, USER, later)).toBeNull()
    const fourMore = failTimes(LOGIN_MAX_FAILED_ATTEMPTS - 1, locked, later)
    expect(lockedUntilOf(fourMore, USER, later)).toBeNull()
  })

  it('does not extend the lock with attempts made while locked', () => {
    const locked = failTimes(LOGIN_MAX_FAILED_ATTEMPTS)

    expect(recordFailure(locked, USER, NOW + MINUTE)).toBe(locked)
  })

  it('counts each username on its own, ignoring case and spaces', () => {
    const book = failTimes(LOGIN_MAX_FAILED_ATTEMPTS)

    expect(lockedUntilOf(book, ' CLIENT@colbits.com ', NOW)).not.toBeNull()
    expect(lockedUntilOf(book, 'admin@colbits.com', NOW)).toBeNull()
  })

  it('a correct login clears the failures', () => {
    const book = clearFailures(failTimes(LOGIN_MAX_FAILED_ATTEMPTS - 1), USER)

    expect(book).toEqual({})
  })

  it('rounds the minutes left up, never below 1', () => {
    expect(minutesLeft(NOW + 14 * MINUTE + 1, NOW)).toBe(15)
    expect(minutesLeft(NOW + 1, NOW)).toBe(1)
  })
})
