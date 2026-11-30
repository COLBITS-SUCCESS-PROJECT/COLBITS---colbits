/**
 * useSessionKeepAlive — keeps the session open while the user is working (NF-06).
 * The server closes a session after 15 minutes without activity, and the map's automatic refresh does not
 * count. So when the user does something (pointer, key, wheel, touch) and the last renewal is at least
 * KEEP_ALIVE_MIN_GAP_MS old, one request renews the session. Nothing is sent while the user is idle.
 */
import { useEffect } from 'react'
import { requestKeepAlive } from '@/services/session/keepAlive.api'

/** Well below the 15-minute limit, and far enough apart not to send a request for every mouse move. */
export const KEEP_ALIVE_MIN_GAP_MS = 60_000

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

export function useSessionKeepAlive(): void {
  useEffect(() => {
    // The session starts at login or at the last request that counted as activity: no need to renew right away.
    let lastRenewalAt = Date.now()
    let inFlight = false

    function handleActivity() {
      if (inFlight || Date.now() - lastRenewalAt < KEEP_ALIVE_MIN_GAP_MS) return
      inFlight = true
      lastRenewalAt = Date.now()
      requestKeepAlive()
        .catch(() => {
          // A 401 is handled by httpClient; any other failure is retried on the next activity.
          lastRenewalAt = 0
        })
        .finally(() => {
          inFlight = false
        })
    }

    ACTIVITY_EVENTS.forEach((name) =>
      window.addEventListener(name, handleActivity, { passive: true })
    )
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, handleActivity))
    }
  }, [])
}
