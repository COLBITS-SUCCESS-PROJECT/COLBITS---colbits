/** Tests for useSessionKeepAlive (NF-06): the session is renewed only by real user activity, at most once a minute. */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { useAuthStore } from '@/stores/auth.store'
import { KEEP_ALIVE_ENDPOINT } from '@/services/session/keepAlive.api'
import { KEEP_ALIVE_MIN_GAP_MS, useSessionKeepAlive } from './useSessionKeepAlive'

const SETTLE_MS = 30

const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS))

describe('useSessionKeepAlive', () => {
  let renewals = 0

  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(() => {
    renewals = 0
    vi.useFakeTimers({ toFake: ['Date'] })
    useAuthStore.getState().setSession({ id: '1', name: 'admin', role: 'ADMIN' }, 'token')
    server.use(
      http.get(`*${KEEP_ALIVE_ENDPOINT}`, () => {
        renewals += 1
        return HttpResponse.json({ message: 'ok' })
      })
    )
  })
  afterEach(() => {
    vi.useRealTimers()
    server.resetHandlers()
  })
  afterAll(() => server.close())

  it('sends nothing while the user does nothing', async () => {
    renderHook(() => useSessionKeepAlive())
    vi.setSystemTime(Date.now() + KEEP_ALIVE_MIN_GAP_MS * 20)

    await settle()
    expect(renewals).toBe(0)
  })

  it('does not renew within a minute of the session start, however much the user moves', async () => {
    renderHook(() => useSessionKeepAlive())

    window.dispatchEvent(new Event('pointermove'))
    window.dispatchEvent(new Event('keydown'))

    await settle()
    expect(renewals).toBe(0)
  })

  it('renews once when the user acts after a minute, not once per event', async () => {
    renderHook(() => useSessionKeepAlive())
    vi.setSystemTime(Date.now() + KEEP_ALIVE_MIN_GAP_MS + 1)

    window.dispatchEvent(new Event('pointerdown'))
    window.dispatchEvent(new Event('pointermove'))
    window.dispatchEvent(new Event('keydown'))

    await vi.waitFor(() => expect(renewals).toBe(1))
    await settle()
    expect(renewals).toBe(1)
  })

  it('stops listening when the layout unmounts', async () => {
    const { unmount } = renderHook(() => useSessionKeepAlive())
    unmount()
    vi.setSystemTime(Date.now() + KEEP_ALIVE_MIN_GAP_MS + 1)

    window.dispatchEvent(new Event('pointerdown'))

    await settle()
    expect(renewals).toBe(0)
  })
})
