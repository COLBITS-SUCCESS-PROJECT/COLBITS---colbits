/** MSW handlers for the auth service — answers like the backend (backend/src/auth/auth.controller.ts). */
import { http, HttpResponse } from 'msw'
import { LOGIN_ENDPOINT } from '@/features/auth/api/auth.api'
import type { LoginRequestDto } from '@/features/auth/api/auth.dto'
import {
  RESET_CONFIRM_ENDPOINT,
  RESET_VERIFY_ENDPOINT,
  type ResetLinkErrorDto,
  type ResetLinkReasonDto,
} from '@/features/auth/api/passwordReset.api'
import { KEEP_ALIVE_ENDPOINT } from '@/services/session/keepAlive.api'
import { LOGOUT_ENDPOINT } from '@/services/session/logout.api'
import { MOCK_LOGIN_USERS } from '../data/auth.fixtures'
import { mockResetLinkState, markMockResetLinkUsed } from '../data/passwordReset.fixtures'
import { isTokenRevoked, revokeToken } from '../data/revokedTokens'
import { bearerToken } from './bearerToken'

const BAD_REQUEST = 400
const UNAUTHORIZED = 401
/** Same limits as backend/src/password-reset/password-reset.service.ts. */
const NEW_PASSWORD_MIN_LENGTH = 8
const NEW_PASSWORD_MAX_BYTES = 72

const RESET_LINK_MESSAGES: Record<ResetLinkReasonDto, string> = {
  invalid: 'This password reset link is not valid',
  expired: 'This password reset link has expired',
  used: 'This password reset link was already used',
}

/** Same body as PasswordResetService for a link that cannot be used. */
function resetLinkProblem(reason: ResetLinkReasonDto) {
  const body: ResetLinkErrorDto = {
    statusCode: BAD_REQUEST,
    message: RESET_LINK_MESSAGES[reason],
    error: 'Bad Request',
    reason,
  }
  return HttpResponse.json(body, { status: BAD_REQUEST })
}

/** Same body as the NestJS backend (UnauthorizedException). */
function unauthorized(message: string) {
  return HttpResponse.json(
    { statusCode: UNAUTHORIZED, message, error: 'Unauthorized' },
    { status: UNAUTHORIZED }
  )
}

export const authHandlers = [
  // POST /auth/login — 200 with a token, or 401 when the username or password is wrong.
  http.post(`*${LOGIN_ENDPOINT}`, async ({ request }) => {
    const { username, password } = (await request.json()) as LoginRequestDto
    const user = MOCK_LOGIN_USERS.find(
      (candidate) => candidate.username === username && candidate.password === password
    )
    return user
      ? HttpResponse.json({ access_token: user.token })
      : unauthorized('Invalid credentials')
  }),

  // GET /auth/profile — the session keep-alive (NF-06); 401 without a token or with an invalidated one.
  http.get(`*${KEEP_ALIVE_ENDPOINT}`, ({ request }) => {
    const token = bearerToken(request)
    if (!token) return unauthorized('Token not found - Access Denied')
    if (isTokenRevoked(token)) return unauthorized('Token has been invalidated (Logged out)')
    return HttpResponse.json({ message: 'Access granted! You are inside the protected route.' })
  }),

  // POST /auth/password-reset/verify — 200 while the link can be used, 400 with `reason` otherwise.
  http.post(`*${RESET_VERIFY_ENDPOINT}`, async ({ request }) => {
    const { token } = (await request.json()) as { token?: unknown }
    const state = mockResetLinkState(token)
    if (state !== 'valid') return resetLinkProblem(state)
    return HttpResponse.json({
      valid: true,
      expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    })
  }),

  // POST /auth/password-reset/confirm — sets the password (not kept by the mock) and uses the link up.
  http.post(`*${RESET_CONFIRM_ENDPOINT}`, async ({ request }) => {
    const { token, password } = (await request.json()) as { token?: unknown; password?: unknown }
    if (
      typeof password !== 'string' ||
      password.length < NEW_PASSWORD_MIN_LENGTH ||
      new TextEncoder().encode(password).length > NEW_PASSWORD_MAX_BYTES
    ) {
      return HttpResponse.json(
        {
          statusCode: BAD_REQUEST,
          message: 'password must be a string of at least 8 characters and at most 72 bytes',
          error: 'Bad Request',
        },
        { status: BAD_REQUEST }
      )
    }
    const state = mockResetLinkState(token)
    if (state !== 'valid') return resetLinkProblem(state)
    markMockResetLinkUsed(token as string)
    return HttpResponse.json({ message: 'Password updated' })
  }),

  // POST /auth/logout — blacklists the bearer token (F-11); 401 without a token or with an invalidated one.
  http.post(`*${LOGOUT_ENDPOINT}`, ({ request }) => {
    const token = bearerToken(request)
    if (!token) return unauthorized('Token not found - Access Denied')
    if (isTokenRevoked(token)) return unauthorized('Token has been invalidated (Logged out)')

    revokeToken(token)
    return HttpResponse.json({ message: 'Successfully logged out' })
  }),
]
