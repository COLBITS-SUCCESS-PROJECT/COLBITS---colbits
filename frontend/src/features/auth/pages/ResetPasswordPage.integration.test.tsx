/**
 * Integration test — ResetPasswordPage + ResetPasswordForm + passwordReset.api + httpClient against
 * the mocked password reset service (MSW). F-05, NF-04: a valid link sets a new password; an invalid,
 * expired or used link changes nothing and says why, in Spanish and English.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import {
  MOCK_RESET_TOKENS,
  markMockResetLinkUsed,
  resetMockResetLinks,
} from '@/mocks/data/passwordReset.fixtures'
import { ROUTES } from '@/app/router/routes'
import { RESET_CONFIRM_ENDPOINT, RESET_VERIFY_ENDPOINT } from '../api/passwordReset.api'
import { ResetPasswordPage } from './ResetPasswordPage'

const NEW_PASSWORD = 'brand-new-pass'

function renderPage(token?: string) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const entry =
    token === undefined
      ? ROUTES.resetPassword
      : `${ROUTES.resetPassword}?token=${encodeURIComponent(token)}`
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path={ROUTES.resetPassword} element={<ResetPasswordPage />} />
          <Route path={ROUTES.login} element={<p>login-page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

async function fillAndSave(password = NEW_PASSWORD, confirmation = password) {
  await userEvent.type(await screen.findByLabelText('Nueva contraseña'), password)
  await userEvent.type(screen.getByLabelText('Confirma la nueva contraseña'), confirmation)
  await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
}

describe('ResetPasswordPage', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(() => resetMockResetLinks())
  afterEach(async () => {
    server.resetHandlers()
    await i18n.changeLanguage('es-CO')
  })
  afterAll(() => server.close())

  it('sets the new password with a valid link and leads to the login page', async () => {
    let sent: unknown
    server.events.on('request:start', async ({ request }) => {
      if (request.url.endsWith(RESET_CONFIRM_ENDPOINT)) sent = await request.clone().json()
    })
    renderPage(MOCK_RESET_TOKENS.VALID)

    expect(screen.getByRole('status', { name: 'Verificando el enlace…' })).toBeInTheDocument()
    await fillAndSave()

    expect(
      await screen.findByRole('heading', { name: 'Contraseña actualizada' })
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ya puedes iniciar sesión con tu nueva contraseña. La anterior dejó de funcionar.'
    )
    expect(sent).toEqual({ token: MOCK_RESET_TOKENS.VALID, password: NEW_PASSWORD })
    server.events.removeAllListeners()

    await userEvent.click(screen.getByRole('link', { name: 'Ir a iniciar sesión' }))
    expect(screen.getByText('login-page')).toBeInTheDocument()
  })

  it('checks the form before sending anything', async () => {
    let confirmCalls = 0
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith(RESET_CONFIRM_ENDPOINT)) confirmCalls += 1
    })
    renderPage(MOCK_RESET_TOKENS.VALID)

    await fillAndSave('short', 'short')
    expect(
      await screen.findByText('La contraseña debe tener al menos 8 caracteres')
    ).toBeInTheDocument()

    await userEvent.clear(screen.getByLabelText('Nueva contraseña'))
    await userEvent.clear(screen.getByLabelText('Confirma la nueva contraseña'))
    await fillAndSave(NEW_PASSWORD, 'something-else')
    expect(await screen.findByText('Las contraseñas no coinciden')).toBeInTheDocument()

    expect(confirmCalls).toBe(0)
    server.events.removeAllListeners()
  })

  it.each([
    [
      'expired',
      MOCK_RESET_TOKENS.EXPIRED,
      'Este enlace de restablecimiento caducó. Pide al administrador de COLBITS que te envíe uno nuevo.',
    ],
    [
      'already used',
      MOCK_RESET_TOKENS.USED,
      'Este enlace de restablecimiento ya se usó. Si necesitas cambiar la contraseña otra vez, pide al administrador de COLBITS un enlace nuevo.',
    ],
    [
      'unknown',
      'nonexistentnonexistentnonexistentnonexist12',
      'Este enlace de restablecimiento no es válido. Pide al administrador de COLBITS que te envíe uno nuevo.',
    ],
  ])('shows no form for an %s link and says why', async (_label, token, message) => {
    renderPage(token)

    expect(
      await screen.findByRole('heading', { name: 'No se puede usar este enlace' })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a iniciar sesión' })).toBeInTheDocument()
  })

  it('says the link is not valid when the address has no token, without asking the server', () => {
    renderPage()

    expect(
      screen.getByRole('heading', { name: 'No se puede usar este enlace' })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('no es válido')
  })

  it('says so when the link is used up while the form is open', async () => {
    renderPage(MOCK_RESET_TOKENS.VALID)
    await screen.findByLabelText('Nueva contraseña')

    markMockResetLinkUsed(MOCK_RESET_TOKENS.VALID)
    await fillAndSave()

    expect(
      await screen.findByRole('heading', { name: 'No se puede usar este enlace' })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('ya se usó')
  })

  it('keeps the form and offers to try again when the password could not be saved', async () => {
    server.use(
      http.post(`*${RESET_CONFIRM_ENDPOINT}`, () => HttpResponse.json({}, { status: 500 }), {
        once: true,
      })
    )
    renderPage(MOCK_RESET_TOKENS.VALID)

    await fillAndSave()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos cambiar la contraseña. Intenta de nuevo.'
    )
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(
      await screen.findByRole('heading', { name: 'Contraseña actualizada' })
    ).toBeInTheDocument()
  })

  it('offers to check the link again when the server cannot be reached', async () => {
    server.use(http.post(`*${RESET_VERIFY_ENDPOINT}`, () => HttpResponse.error(), { once: true }))
    renderPage(MOCK_RESET_TOKENS.VALID)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos conectar con el servidor. Intenta de nuevo.'
    )
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))

    expect(await screen.findByLabelText('Nueva contraseña')).toBeInTheDocument()
  })

  it('is available in English', async () => {
    await i18n.changeLanguage('en')
    renderPage(MOCK_RESET_TOKENS.EXPIRED)

    expect(
      await screen.findByRole('heading', { name: 'This link cannot be used' })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This password reset link has expired. Ask the COLBITS administrator to send you a new one.'
    )
    expect(screen.getByRole('link', { name: 'Go to log in' })).toBeInTheDocument()
  })
})
