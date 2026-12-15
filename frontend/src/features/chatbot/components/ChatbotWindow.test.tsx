/** SPEC-CHAT §8 · The assistant window: conversation, answers, chips, download, errors and i18n. */
import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_TOKENS } from '@/mocks/data/nodes.fixtures'
import { chatAnswerFixture } from '@/mocks/handlers/chat.handlers'
import { useAuthStore } from '@/stores/auth.store'
import { ChatbotWindow, STARTER_QUESTIONS } from './ChatbotWindow'

let asked: { message: string; authorization: string | null }[] = []
let downloads: (string | null)[] = []

function renderWindow(open = true) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const wrap = (node: ReactNode) => (
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  )
  const onClose = vi.fn()
  const view = render(wrap(<ChatbotWindow open={open} onClose={onClose} />))
  return {
    onClose,
    rerender: (isOpen: boolean) =>
      view.rerender(wrap(<ChatbotWindow open={isOpen} onClose={onClose} />)),
  }
}

const input = () => screen.getByRole('textbox', { name: 'Tu pregunta' })
const log = () => screen.getByRole('log', { name: 'Conversación con el asistente' })

describe('ChatbotWindow (SPEC-CHAT §8)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(async () => {
    await i18n.changeLanguage('es-CO')
    asked = []
    downloads = []
    useAuthStore.getState().setSession({ id: 'u1', name: 'C', role: 'VIEWER' }, MOCK_TOKENS.DEV)
    server.events.on('request:start', async ({ request }) => {
      const url = new URL(request.url)
      if (request.method === 'POST' && url.pathname.endsWith('/chat')) {
        const body = (await request.clone().json()) as { message: string }
        asked.push({ message: body.message, authorization: request.headers.get('Authorization') })
      }
      if (url.pathname.includes('/chat/export/')) {
        downloads.push(request.headers.get('Authorization'))
      }
    })
  })
  afterEach(() => {
    server.events.removeAllListeners()
    server.resetHandlers()
    useAuthStore.getState().clearAuth()
    vi.restoreAllMocks()
  })
  afterAll(() => server.close())

  it('[CA-CHAT-FE-01] opens with the greeting and the 6 starting chips, without the preview', () => {
    renderWindow()
    expect(within(log()).getByText(/soy el asistente de Colbits/)).toBeVisible()
    const chips = within(screen.getByRole('list', { name: 'Preguntas sugeridas' })).getAllByRole(
      'button'
    )
    expect(chips.map((chip) => chip.textContent)).toEqual([...STARTER_QUESTIONS])
    expect(screen.queryByText(/Vista previa/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Enviar pregunta' })).toBeDisabled()
  })

  it('[CA-CHAT-FE-02] Enter sends POST /chat, then shows the question, "Consultando…" and the answer', async () => {
    let release: () => void = () => {}
    server.use(
      http.post('*/chat', async ({ request }) => {
        const { message } = (await request.json()) as { message: string }
        await new Promise<void>((resolve) => (release = resolve))
        return HttpResponse.json(chatAnswerFixture(message))
      })
    )
    const user = userEvent.setup()
    renderWindow()

    await user.type(input(), '¿Cuántos Falcons hay?{Enter}')

    expect(within(log()).getByText('¿Cuántos Falcons hay?')).toBeVisible()
    expect(await screen.findByText('Consultando…')).toBeVisible()
    expect(input()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Enviar pregunta' })).toBeDisabled()
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0]).toEqual({
      message: '¿Cuántos Falcons hay?',
      authorization: `Bearer ${MOCK_TOKENS.DEV}`,
    })

    act(() => release())
    const answer = await within(log()).findByText('6')
    expect(answer.tagName).toBe('STRONG')
    expect(screen.queryByText('Consultando…')).toBeNull()
  })

  it('Shift+Enter adds a line instead of sending', async () => {
    const user = userEvent.setup()
    renderWindow()
    await user.type(input(), 'fallas{Shift>}{Enter}{/Shift}hoy')
    expect(input()).toHaveValue('fallas\nhoy')
    expect(asked).toHaveLength(0)
  })

  it('[CA-CHAT-FE-03] a table answer is drawn as a table with the scope and range note', async () => {
    const user = userEvent.setup()
    renderWindow()

    await user.type(input(), 'Muéstrame el listado de Falcons{Enter}')
    const table = await within(log()).findByRole('table')
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).toEqual(['Falcon', 'Fusible', 'Nodo', 'Circuito'])
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(log()).getByText('Toda tu red asignada')).toBeVisible()

    await user.type(input(), '¿Qué fallas hubo hoy?{Enter}')
    expect(await within(log()).findByText('Toda tu red asignada · Hoy')).toBeVisible()
  })

  it('[CA-CHAT-FE-04] "Descargar Excel" asks for the file with the token', async () => {
    const createObjectURL = vi.fn(() => 'blob:chat')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const user = userEvent.setup()
    renderWindow()

    await user.type(input(), 'Dame el Excel{Enter}')
    await user.click(await screen.findByRole('button', { name: 'Descargar Excel' }))

    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(downloads).toEqual([`Bearer ${MOCK_TOKENS.DEV}`])
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('falcons-por-nodo.xlsx')
  })

  it('[CA-CHAT-FE-05] a chip sends its text as the question', async () => {
    const user = userEvent.setup()
    renderWindow()

    await user.click(screen.getByRole('button', { name: STARTER_QUESTIONS[0] }))

    await waitFor(() => expect(asked.map((q) => q.message)).toEqual([STARTER_QUESTIONS[0]]))
    // The answer's own suggestions replace the starters, and sending one asks again.
    await user.click(
      await screen.findByRole('button', { name: 'Muéstrame el listado de Falcons en mi red' })
    )
    await waitFor(() => expect(asked).toHaveLength(2))
  })

  it('[CA-CHAT-FE-05] in English the starting chips are translated, but the question sent stays in Spanish', async () => {
    await act(() => i18n.changeLanguage('en'))
    const user = userEvent.setup()
    renderWindow()

    await user.click(screen.getByRole('button', { name: 'How many Falcons are in my network?' }))

    await waitFor(() => expect(asked.map((q) => q.message)).toEqual([STARTER_QUESTIONS[0]]))
  })

  it('[CA-CHAT-FE-06] when the API fails the error shows and the question stays in the field', async () => {
    server.use(http.post('*/chat', () => HttpResponse.json({}, { status: 500 })))
    const user = userEvent.setup()
    renderWindow()

    await user.type(input(), 'cuantos falcons hay{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pude consultar en este momento. Intenta de nuevo.'
    )
    expect(input()).toHaveValue('cuantos falcons hay')
  })

  it('switches languages with the conversation intact and keeps it when reopened', async () => {
    const user = userEvent.setup()
    const { onClose, rerender } = renderWindow()
    await user.type(input(), '¿Cuántos Falcons hay?{Enter}')
    await within(log()).findByText('6')
    await user.type(input(), 'Circuito 2')

    await act(async () => {
      await i18n.changeLanguage('en')
    })
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Circuito 2')
    expect(screen.getByRole('dialog', { name: 'Colbits assistant' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()

    rerender(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(true)
    expect(screen.getByRole('textbox')).toHaveValue('Circuito 2')
    expect(screen.getByText('¿Cuántos Falcons hay?')).toBeVisible()
  })
})
