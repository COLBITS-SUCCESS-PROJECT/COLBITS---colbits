/** Decides which message the change password page shows when the change fails (F-05, NF-05). */
import { ApiError } from '@/services/http/httpClient'

/** Kinds of failure — also the i18n keys under `auth:changePassword.error`. */
export type ChangePasswordErrorKind =
  'CURRENT_PASSWORD_WRONG' | 'ACCOUNT_LOCKED' | 'NETWORK' | 'UNKNOWN'

const BAD_REQUEST = 400
const TOO_MANY_REQUESTS = 429

export function toChangePasswordErrorKind(error: unknown): ChangePasswordErrorKind {
  if (error instanceof ApiError) {
    // The form already checks the new password, so a 400 left means the current one is wrong.
    if (error.status === BAD_REQUEST) return 'CURRENT_PASSWORD_WRONG'
    if (error.status === TOO_MANY_REQUESTS) return 'ACCOUNT_LOCKED'
    return 'UNKNOWN'
  }
  // fetch rejects with a TypeError when the server cannot be reached (down, offline, CORS).
  if (error instanceof TypeError) return 'NETWORK'
  return 'UNKNOWN'
}
