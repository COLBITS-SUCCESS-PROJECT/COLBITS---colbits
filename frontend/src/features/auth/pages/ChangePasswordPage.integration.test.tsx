/**
 * Integration test — ChangePasswordPage + ChangePasswordForm + auth.api + httpClient + useLogout
 * against the mocked auth service (MSW). F-05, NF-04, NF-05: the signed-in user replaces their
 * password; the session then ends and the login page says why.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_LOGIN_TOKENS } from '@/mocks/data/auth.fixtures'
import { resetRevokedTokens } from '@/mocks/data/revokedTokens'
import { useAuthStore, type AuthUser } from '@/stores/auth.store'
import { ROUTES } from '@/app/router/routes'
import { CHANGE_PASSWORD_ENDPOINT } from '../api/auth.api'
import { ChangePasswordPage } from './ChangePasswordPage'
import { LoginPage } from './LoginPage'

const CLIENT: AuthUser = { id: '2', name: 'client@colbits.com', role: 'VIEWER' }
const CURRENT_PASSWORD = 'adminpassword'
const TOO_MANY_REQUESTS = 429

function renderPage() {
  useAuthStore.getState().setSession(CLIENT, MOCK_LOGIN_TOKENS.CONSULTA)
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[ROUTES.changePassword]}>
        <Routes>
          <Route path={ROUTES.changePassword} element={<ChangePasswordPage />} />
          <Route path={ROUTES.login} element={<LoginPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

async function fill(current: string, next: string, confirm = next) {
  await userEvent.type(screen.getByLabelText('Contraseña actual'), current)
  await userEvent.type(screen.getByLabelText('Nueva contraseña'), next)
  await userEvent.type(screen.getByLabelText('Confirma la nueva contraseña'), confirm)
  await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
}

describe('ChangePasswordPage', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(() => {
    useAuthStore.getState().clearAuth()
    resetRevokedTokens()
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())

  it('changes the password, ends the session and asks to log in with the new one', async () => {
    let sent: unknown = null
    server.events.on('request:start', async ({ request }) => {
      if (request.url.endsWith(CHANGE_PASSWORD_ENDPOINT)) sent = await request.clone().json()
    })
    renderPage()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Cambiar contraseña' })
    ).toBeInTheDocument()

    await fill(CURRENT_PASSWORD, 'my-own-password')

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Tu contraseña se cambió. Inicia sesión con la nueva.'
    )
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(sent).toEqual({ current_password: CURRENT_PASSWORD, new_password: 'my-own-password' })
    server.events.removeAllListeners()
  })

  it('says so when the current password is wrong, and keeps the session', async () => {
    renderPage()

    await fill('not-my-password', 'my-own-password')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La contraseña actual es incorrecta.'
    )
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('says so when the account is locked after too many wrong passwords (NF-05)', async () => {
    server.use(
      http.post(`*${CHANGE_PASSWORD_ENDPOINT}`, () =>
        HttpResponse.json({}, { status: TOO_MANY_REQUESTS })
      )
    )
    renderPage()

    await fill(CURRENT_PASSWORD, 'my-own-password')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Demasiados intentos fallidos: tu cuenta está bloqueada por unos minutos.'
    )
  })

  it('checks the new password before asking the server', async () => {
    let requests = 0
    server.events.on('request:start', () => {
      requests += 1
    })
    renderPage()

    await fill(CURRENT_PASSWORD, 'short', 'shorter')

    expect(screen.getByText('Usa al menos 8 caracteres')).toBeInTheDocument()
    expect(screen.getByText('Las contraseñas no coinciden')).toBeInTheDocument()
    expect(requests).toBe(0)
    server.events.removeAllListeners()
  })
})
