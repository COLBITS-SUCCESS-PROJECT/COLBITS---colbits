/**
 * Password reset link calls (F-05) — the page the recovery email links to. No session is needed,
 * and the token travels in the body, never in the request URL.
 * Same paths as backend/src/password-reset/password-reset.controller.ts.
 */
import { httpClient } from '@/services/http/httpClient'

export const RESET_VERIFY_ENDPOINT = '/auth/password-reset/verify'
export const RESET_CONFIRM_ENDPOINT = '/auth/password-reset/confirm'

/** Why the backend refuses a link: unknown (or inactive account), expired, or already used. */
export type ResetLinkReasonDto = 'invalid' | 'expired' | 'used'

/** 200 of POST /auth/password-reset/verify. */
export interface ResetLinkStatusDto {
  valid: true
  expires_at: string
}

/** 400 of both endpoints when the link cannot be used. */
export interface ResetLinkErrorDto {
  statusCode: 400
  message: string
  error: string
  reason: ResetLinkReasonDto
}

/** Resolves when the link can be used; rejects with an ApiError 400 (with `reason`) when not. */
export async function verifyResetLink(token: string): Promise<ResetLinkStatusDto> {
  return httpClient<ResetLinkStatusDto>(RESET_VERIFY_ENDPOINT, {
    method: 'POST',
    body: { token },
    skipAuthRedirect: true,
  })
}

/** Sets the new password and uses the link up. */
export async function confirmPasswordReset(token: string, password: string): Promise<void> {
  await httpClient<{ message: string }>(RESET_CONFIRM_ENDPOINT, {
    method: 'POST',
    body: { token, password },
    skipAuthRedirect: true,
  })
}
