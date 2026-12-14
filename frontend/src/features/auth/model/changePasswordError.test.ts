/** Unit tests for the change password error classification (F-05, NF-05). */
import { describe, it, expect } from 'vitest'
import { ApiError } from '@/services/http/httpClient'
import { toChangePasswordErrorKind } from './changePasswordError'

describe('toChangePasswordErrorKind', () => {
  it('reads a 400 as a wrong current password', () => {
    expect(toChangePasswordErrorKind(new ApiError(400, 'Bad Request', ''))).toBe(
      'CURRENT_PASSWORD_WRONG'
    )
  })

  it('reads a 429 as a locked account', () => {
    expect(toChangePasswordErrorKind(new ApiError(429, 'Too Many Requests', ''))).toBe(
      'ACCOUNT_LOCKED'
    )
  })

  it('reads a failed fetch as a network problem', () => {
    expect(toChangePasswordErrorKind(new TypeError('Failed to fetch'))).toBe('NETWORK')
  })

  it('reads anything else as unknown', () => {
    expect(toChangePasswordErrorKind(new ApiError(500, 'Server error', ''))).toBe('UNKNOWN')
    expect(toChangePasswordErrorKind(new Error('boom'))).toBe('UNKNOWN')
  })
})
