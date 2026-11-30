/**
 * Acceptance tests — [F-28, F-72] time series of the node with the Falcon telemetry history.
 * Runs the tab against the mocked node service (MSW).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_TOKENS } from '@/mocks/data/nodes.fixtures'
import { useAuthStore, type AuthUser } from '@/stores/auth.store'
import { NodeTimeSeries } from './NodeTimeSeries'

const USER: AuthUser = { id: 'u1', name: 'Consulta', email: 'c@colbits.test', role: 'VIEWER' }
/** F-72 example in the mock: set A (R, S, T) and set B (R, S); fuse A-R had its Falcon replaced. */
const NODE = 'ND04821A07'
const SERVER_ERROR = 500

function openNodeView(nodeId = NODE) {
  useAuthStore.getState().setSession(USER, MOCK_TOKENS.NORTH)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <NodeTimeSeries nodeId={nodeId} />
    </QueryClientProvider>
  )
}

describe('NodeTimeSeries', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(async () => {
    useAuthStore.getState().clearAuth()
    await i18n.changeLanguage('es-CO')
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())

  it('shows a loading state first, then the first fuse with its Falcon and custom_id', async () => {
    openNodeView()

    expect(
      screen.getByRole('status', { name: 'Cargando el historial del nodo' })
    ).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'A · R · FAL-00409' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(
      screen.getByText(`custom_id: ${NODE}-A-R · el historial se conserva tras cambios de hardware`)
    ).toBeInTheDocument()
  })

  it('F-72: draws the six Falcon charts of the selected fuse, fuse state and voltage separate', async () => {
    openNodeView()
    await screen.findByRole('button', { name: 'A · R · FAL-00409' })

    const titles = screen
      .getAllByRole('figure')
      .map((figure) => figure.querySelector('figcaption')?.textContent)
    expect(titles).toEqual([
      'Estado del fusible · R · FAL-00409',
      'Presencia de tensión · R · FAL-00409',
      'Temperatura interna (°C) · R · FAL-00409',
      'Supercondensador (%) · R · FAL-00409',
      'Panel solar (V) · R · FAL-00409',
      'Inclinación (°) · R · FAL-00409',
    ])
  })

  it('F-72: the user picks the fuse, across fuse sets', async () => {
    const user = userEvent.setup()
    openNodeView()

    await user.click(await screen.findByRole('button', { name: 'B · R · FAL-00412' }))

    expect(screen.getByRole('button', { name: 'B · R · FAL-00412' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getAllByRole('figure')[0]).toHaveTextContent('Estado del fusible · R · FAL-00412')
  })

  it('says so when the selected fuse has no records', async () => {
    const user = userEvent.setup()
    openNodeView()

    await user.click(await screen.findByRole('button', { name: 'B · S' }))

    expect(screen.queryByRole('figure')).not.toBeInTheDocument()
    expect(
      screen.getByText('Este fusible no tiene registros Falcon en este periodo.')
    ).toBeInTheDocument()
  })

  it('keeps the history continuous when a Falcon was replaced, and tells which one', async () => {
    openNodeView()

    const section = await screen.findByRole('region', { name: 'Dispositivos reemplazados' })
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(section).toHaveTextContent('FAL-00331 reemplazado por FAL-00409')
  })

  it('asks for another period when the user changes it', async () => {
    const requested: string[] = []
    server.use(
      http.get('*/nodes/:name/telemetry', ({ request }) => {
        const url = new URL(request.url)
        requested.push(
          String(
            (new Date(url.searchParams.get('to') ?? '').getTime() -
              new Date(url.searchParams.get('from') ?? '').getTime()) /
              3_600_000
          )
        )
        return HttpResponse.json({
          node: NODE,
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
          units: { falcon: {}, smac: {} },
          fuse_sets: [],
          transformers: [],
        })
      })
    )
    const user = userEvent.setup()
    openNodeView()
    await screen.findByText('No hay registros Falcon en este periodo.')

    await user.click(screen.getByRole('button', { name: '24 h' }))
    await screen.findByText('No hay registros Falcon en este periodo.')

    await user.click(screen.getByRole('button', { name: '30 días' }))
    await screen.findByText('No hay registros Falcon en este periodo.')

    // 30 days stays inside the 31-day limit of the backend.
    expect(requested).toEqual(['168', '24', '720'])
  })

  it('shows that the node is not available when it is outside the scope', async () => {
    openNodeView('OUT-OF-SCOPE')

    expect(await screen.findByRole('alert')).toHaveTextContent('Este nodo no está disponible.')
  })

  it('offers a retry when the history cannot be loaded', async () => {
    server.use(
      http.get('*/nodes/:name/telemetry', () =>
        HttpResponse.json(
          { title: 'Error', detail: 'x', status: SERVER_ERROR },
          { status: SERVER_ERROR }
        )
      )
    )
    openNodeView()

    const alert = await screen.findByRole('alert')

    expect(alert).toHaveTextContent('No se pudo cargar el historial del nodo.')
    expect(within(alert).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})
