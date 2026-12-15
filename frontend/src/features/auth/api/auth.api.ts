/** Auth service calls — one function per endpoint. */
import { httpClient } from '@/services/http/httpClient'
import type { AuthSession, LoginCredentials } from '../model/auth.types'
import type { ChangePasswordRequestDto, LoginRequestDto, LoginResponseDto } from './auth.dto'
import { decodeAccessToken, toAuthUser } from './auth.mapper'

// PROVISIONAL — pending OpenAPI confirmation (OQ-02). Same path as the backend repo today.
export const LOGIN_ENDPOINT = '/auth/login'
export const CHANGE_PASSWORD_ENDPOINT = '/auth/change-password'

/**
 * F-05: the signed-in user replaces their own password. The backend then ends every session of the
 * account, this one included. A wrong current password is a 400 (not a 401, so the page is not
 * reloaded); 429 while the account is locked after too many wrong passwords (NF-05).
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const body: ChangePasswordRequestDto = {
    current_password: currentPassword,
    new_password: newPassword,
  }
  await httpClient<unknown>(CHANGE_PASSWORD_ENDPOINT, { method: 'POST', body })
}

/** Logs in and returns the session. A wrong username or password rejects with an ApiError 401. */
export async function login(credentials: LoginCredentials): Promise<AuthSession> {
  const body: LoginRequestDto = { username: credentials.username, password: credentials.password }
  const response = await httpClient<LoginResponseDto>(LOGIN_ENDPOINT, {
    method: 'POST',
    body,
    // Here a 401 means wrong credentials, not an expired session: show the message, don't reload.
    skipAuthRedirect: true,
  })
  const token = response.access_token
  return { token, user: toAuthUser(decodeAccessToken(token)) }
}
