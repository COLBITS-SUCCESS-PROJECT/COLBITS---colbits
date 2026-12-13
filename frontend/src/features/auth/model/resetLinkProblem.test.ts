/** Unit tests for the message choice of the reset password page (F-05). */
import { describe, it, expect } from 'vitest'
import { ApiError } from '@/services/http/httpClient'
import { isLinkProblem, toResetProblem } from './resetLinkProblem'

const badRequest = (body: unknown) => new ApiError(400, 'Error', '', [], body)

describe('toResetProblem', () => {
  it.each([
    ['invalid', 'INVALID'],
    ['expired', 'EXPIRED'],
    ['used', 'USED'],
  ])('reads the backend reason %s as %s', (reason, problem) => {
    expect(toResetProblem(badRequest({ statusCode: 400, reason }))).toBe(problem)
  })

  it('treats any other API error as unknown, e.g. a refused password or a 500', () => {
    expect(toResetProblem(badRequest({ message: 'password must be…' }))).toBe('UNKNOWN')
    expect(toResetProblem(badRequest({ reason: 'something-else' }))).toBe('UNKNOWN')
    expect(toResetProblem(new ApiError(500, 'Error', ''))).toBe('UNKNOWN')
  })

  it('says the server cannot be reached when fetch fails', () => {
    expect(toResetProblem(new TypeError('Failed to fetch'))).toBe('NETWORK')
    expect(toResetProblem(new Error('boom'))).toBe('UNKNOWN')
  })
})

describe('isLinkProblem', () => {
  it('is true only for the problems a new link solves', () => {
    expect(['INVALID', 'EXPIRED', 'USED'].every((p) => isLinkProblem(p as never))).toBe(true)
    expect(isLinkProblem('NETWORK')).toBe(false)
    expect(isLinkProblem('UNKNOWN')).toBe(false)
  })
})
