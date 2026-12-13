/** Integration test — the real route tree sends visitors without a session to the login page (AC5). */
import { describe, it, expect, beforeEach } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@/i18n'
import { useAuthStore } from '@/stores/auth.store'
import { appRoutes } from './appRoutes'
import { ROUTES } from './routes'

/** Lazy routes load their module on first visit, which can take more than the default 1 s on a busy CI run. */
const LAZY_ROUTE_TIMEOUT = { timeout: 10_000 }
/** Test timeout above LAZY_ROUTE_TIMEOUT: /analysis loads Recharts lazily, slow when the whole suite runs. */
const LAZY_TEST_TIMEOUT_MS = 15_000

function renderAppAt(path: string) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return router
}

describe('appRoutes', () => {
  beforeEach(() => useAuthStore.getState().clearAuth())

  it.each([ROUTES.home, ROUTES.dashboard, ROUTES.analysis, ROUTES.reports])(
    'opens the login page when a visitor without a session goes to %s (AC5)',
    async (path) => {
      // Arrange & Act
      const router = renderAppAt(path)

      // Assert
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' }, LAZY_ROUTE_TIMEOUT)
      ).toBeInTheDocument()
      expect(router.state.location.pathname).toBe(ROUTES.login)
    },
    LAZY_TEST_TIMEOUT_MS
  )

  it('opens user management for an administrator (SCRUM-250)', async () => {
    useAuthStore.getState().setSession({ id: 'a-1', name: 'Admin', role: 'ADMIN' }, 'token')

    renderAppAt(ROUTES.users)

    // The page asks the user service first; its contents are covered by UserManagementPage.test.tsx.
    expect(
      await screen.findByRole('status', { name: 'Cargando usuarios…' }, LAZY_ROUTE_TIMEOUT)
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir asistente' }))
    expect(screen.getByRole('dialog', { name: 'Asistente Colbits' })).toBeVisible()
  })

  it.each([
    ['a visitor without a session', false],
    ['a signed-in user', true],
  ])(
    'opens the password reset page for %s (F-05)',
    async (_label, signedIn) => {
      if (signedIn) {
        useAuthStore.getState().setSession({ id: 'c-1', name: 'Client', role: 'VIEWER' }, 'token')
      }

      // Without a token the page needs no request: it says the link cannot be used.
      const router = renderAppAt(ROUTES.resetPassword)

      expect(
        await screen.findByRole(
          'heading',
          { level: 1, name: 'No se puede usar este enlace' },
          LAZY_ROUTE_TIMEOUT
        )
      ).toBeInTheDocument()
      expect(router.state.location.pathname).toBe(ROUTES.resetPassword)
    },
    LAZY_TEST_TIMEOUT_MS
  )

  it('shows the not-found page for an unknown address', async () => {
    renderAppAt('/does-not-exist')

    expect(
      await screen.findByText('Página no encontrada', {}, LAZY_ROUTE_TIMEOUT)
    ).toBeInTheDocument()
  })
})
