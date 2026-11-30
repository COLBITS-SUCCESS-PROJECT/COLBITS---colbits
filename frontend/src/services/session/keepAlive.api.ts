/**
 * Session keep-alive (NF-06). The map's own refresh does not count as activity on the server, so while
 * the user works (moves the map, types, clicks) the app sends this request now and then.
 */
import { httpClient } from '@/services/http/httpClient'

// Backend: backend/src/auth/auth.controller.ts — GET /auth/profile only passes the AuthGuard, which renews the session.
export const KEEP_ALIVE_ENDPOINT = '/auth/profile'

/** A 401 means the session ended: httpClient already sends the user to the login page. */
export async function requestKeepAlive(): Promise<void> {
  await httpClient<unknown>(KEEP_ALIVE_ENDPOINT)
}
