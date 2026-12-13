/** Decides what the reset password page says when a call fails (F-05). */
import { ApiError } from '@/services/http/httpClient'
import type { ResetLinkReasonDto } from '../api/passwordReset.api'

/**
 * What went wrong — also the i18n keys under `auth:resetPassword.problem`.
 * INVALID, EXPIRED and USED end the flow: the user needs a new link. NETWORK and UNKNOWN can be retried.
 */
export type ResetProblem = 'INVALID' | 'EXPIRED' | 'USED' | 'NETWORK' | 'UNKNOWN'

const LINK_PROBLEMS: Record<ResetLinkReasonDto, ResetProblem> = {
  invalid: 'INVALID',
  expired: 'EXPIRED',
  used: 'USED',
}

export function isLinkProblem(problem: ResetProblem): boolean {
  return problem === 'INVALID' || problem === 'EXPIRED' || problem === 'USED'
}

function reasonOf(error: ApiError): ResetLinkReasonDto | null {
  const body = error.body
  if (typeof body !== 'object' || body === null || !('reason' in body)) return null
  const reason = (body as { reason: unknown }).reason
  return reason === 'invalid' || reason === 'expired' || reason === 'used' ? reason : null
}

export function toResetProblem(error: unknown): ResetProblem {
  if (error instanceof ApiError) {
    const reason = reasonOf(error)
    return reason ? LINK_PROBLEMS[reason] : 'UNKNOWN'
  }
  // fetch rejects with a TypeError when the server cannot be reached (down, offline, CORS).
  if (error instanceof TypeError) return 'NETWORK'
  return 'UNKNOWN'
}
