/** MSW handlers for the auth service — answers like the backend (backend/src/auth/auth.controller.ts). */
import { http, HttpResponse } from 'msw'
import { CHANGE_PASSWORD_ENDPOINT, LOGIN_ENDPOINT } from '@/features/auth/api/auth.api'
import type { ChangePasswordRequestDto, LoginRequestDto } from '@/features/auth/api/auth.dto'
import { NEW_PASSWORD_MIN_LENGTH } from '@/features/auth/schemas/changePassword.schema'
import { KEEP_ALIVE_ENDPOINT } from '@/services/session/keepAlive.api'
import { LOGOUT_ENDPOINT } from '@/services/session/logout.api'
import { MOCK_LOGIN_USERS } from '../data/auth.fixtures'
import { isTokenRevoked, revokeToken } from '../data/revokedTokens'
import { bearerToken } from './bearerToken'

const BAD_REQUEST = 400
const UNAUTHORIZED = 401

/** Same body as the NestJS backend (BadRequestException). */
function badRequest(message: string) {
  return HttpResponse.json(
    { statusCode: BAD_REQUEST, message, error: 'Bad Request' },
    { status: BAD_REQUEST }
  )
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

  // POST /auth/change-password — F-05: 400 for a wrong current password (not 401, so the app keeps
  // the page) or a refused new one; on success the session ends, like the backend. The mock users
  // keep their password, so the same login keeps working in dev.
  http.post(`*${CHANGE_PASSWORD_ENDPOINT}`, async ({ request }) => {
    const token = bearerToken(request)
    if (!token) return unauthorized('Token not found - Access Denied')
    if (isTokenRevoked(token)) return unauthorized('Token has been invalidated (Logged out)')
    const user = MOCK_LOGIN_USERS.find((candidate) => candidate.token === token)
    if (!user) return unauthorized('Session expired or no longer valid')

    const body = (await request.json()) as ChangePasswordRequestDto
    if (body.current_password !== user.password) {
      return badRequest('Current password is incorrect')
    }
    if ((body.new_password ?? '').length < NEW_PASSWORD_MIN_LENGTH) {
      return badRequest('new_password must be a string of at least 8 characters')
    }
    if (body.new_password === body.current_password) {
      return badRequest('new_password must be different from the current password')
    }
    revokeToken(token)
    return HttpResponse.json({ message: 'Password changed' })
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
