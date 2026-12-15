/**
 * Acceptance tests — [F-28, F-72, F-75] time series of the node: Falcon telemetry of its fuses
 * (SCRUM-309) and SMAC telemetry of its transformer (SCRUM-310). Runs against the mocked node service (MSW).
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
/**
 * F-72 example in the mock: set A (R, S, T), set B (R, S) and one SMAC. Fuse A-R had its Falcon
 * replaced (FAL-00331 → FAL-00409) and the transformer its SMAC (SMA-00117 → SMA-00218).
 */
const NODE = 'ND04821A07'
const TRANSFORMER_CHIP = `SMA-00218 · ${NODE}-T1`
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

const chartTitles = () =>
  screen.getAllByRole('figure').map((figure) => figure.querySelector('figcaption')?.textContent)

const emptyResponse = (url: URL) => ({
  node: NODE,
  from: url.searchParams.get('from'),
  to: url.searchParams.get('to'),
  units: { falcon: {}, smac: {} },
  fuse_sets: [],
  transformers: [],
})

describe('NodeTimeSeries', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(async () => {
    useAuthStore.getState().clearAuth()
    await i18n.changeLanguage('es-CO')
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())

  it('shows a loading state first, then the Falcon charts of the fuses', async () => {
    openNodeView()

    expect(
      screen.getByRole('status', { name: 'Cargando el historial del nodo' })
    ).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Fusibles · Falcon' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: TRANSFORMER_CHIP })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(
      screen.getByText(
        'Cada fusible se sigue por su custom_id · el historial se conserva tras cambios de hardware'
      )
    ).toBeInTheDocument()
  })

  it('F-72 AC2: fuse state and voltage presence are separate charts, each broken down by fuse set', async () => {
    openNodeView()
    await screen.findByRole('button', { name: 'Fusibles · Falcon' })

    expect(chartTitles().slice(0, 4)).toEqual([
      'Estado del fusible · Conjunto A',
      'Estado del fusible · Conjunto B',
      'Presencia de tensión · Conjunto A',
      'Presencia de tensión · Conjunto B',
    ])
    const [stateA, stateB] = screen.getAllByRole('figure')
    expect(
      within(stateA)
        .getAllByRole('listitem')
        .map((lane) => lane.firstChild?.textContent)
    ).toEqual(['R · FAL-00409', 'S · FAL-00410', 'T · FAL-00411'])
    expect(
      within(stateB)
        .getAllByRole('listitem')
        .map((lane) => lane.firstChild?.textContent)
    ).toEqual(['R · FAL-00412', 'S'])
  })

  it('F-72 AC3: temperature, supercapacitor, solar panel and tilt have a chart with one line per fuse', async () => {
    openNodeView()
    await screen.findByRole('button', { name: 'Fusibles · Falcon' })

    expect(chartTitles().slice(4)).toEqual([
      'Temperatura interna (°C)',
      'Supercondensador (%)',
      'Panel solar (V)',
      'Inclinación (°)',
    ])
    const temperature = screen.getAllByRole('figure')[4]
    expect(within(temperature).getByRole('list', { name: 'Leyenda' })).toHaveTextContent(
      'A · R · FAL-00409A · S · FAL-00410A · T · FAL-00411B · R · FAL-00412B · S'
    )
  })

  it('says so in the lane of a fuse without records', async () => {
    openNodeView()
    await screen.findByRole('button', { name: 'Fusibles · Falcon' })

    const stateB = screen.getAllByRole('figure')[1]
    expect(within(stateB).getAllByRole('listitem')[1]).toHaveTextContent('Sin registros')
  })

  it('F-75: keeps the Falcon history continuous when a Falcon was replaced, and tells which one', async () => {
    openNodeView()

    const section = await screen.findByRole('region', { name: 'Dispositivos reemplazados' })
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(section).toHaveTextContent(`${NODE}-A-R: FAL-00331 reemplazado por FAL-00409`)
  })

  it('F-72: the user opens the SMAC charts of the transformer, units in V and A', async () => {
    const user = userEvent.setup()
    openNodeView()

    await user.click(await screen.findByRole('button', { name: TRANSFORMER_CHIP }))

    expect(screen.getByRole('button', { name: TRANSFORMER_CHIP })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(
      screen.getByText(`custom_id: ${NODE}-T1 · el historial se conserva tras cambios de hardware`)
    ).toBeInTheDocument()
    expect(chartTitles()).toEqual([
      'Tensiones por fase (V) · SMA-00218',
      'Corrientes por fase (A) · SMA-00218',
      'Potencia activa / reactiva / aparente · SMA-00218',
      'Factor de potencia · SMA-00218',
      'Carga y desbalance (%) · SMA-00218',
    ])
    const [voltages, currents, power, , load] = screen.getAllByRole('figure')
    expect(within(voltages).getByRole('list', { name: 'Leyenda' })).toHaveTextContent(
      'Fase AFase BFase C'
    )
    expect(within(currents).getByRole('list', { name: 'Leyenda' })).toHaveTextContent('Neutro')
    expect(within(power).getByRole('list', { name: 'Leyenda' })).toHaveTextContent(
      'Activa (W)Reactiva (VAr)Aparente (VA)'
    )
    expect(within(load).getByRole('list', { name: 'Leyenda' })).toHaveTextContent(
      'CargaDesbalance de corrienteDesbalance de tensión'
    )
  })

  it('F-75: the SMAC history stays continuous when the SMAC was replaced, and tells which one', async () => {
    const user = userEvent.setup()
    openNodeView()

    await user.click(await screen.findByRole('button', { name: TRANSFORMER_CHIP }))

    const section = screen.getByRole('region', { name: 'Dispositivos reemplazados' })
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(section).toHaveTextContent(`${NODE}-T1: SMA-00117 reemplazado por SMA-00218`)
  })

  it('says so when the transformer has no SMAC records in the period', async () => {
    server.use(
      http.get('*/nodes/:name/telemetry', ({ request }) =>
        HttpResponse.json({
          ...emptyResponse(new URL(request.url)),
          fuse_sets: [
            {
              id: 1,
              set_id: null,
              fuses: [
                {
                  id: `${NODE}-A-R`,
                  phase: 'R',
                  readings: [
                    {
                      recorded_at: '2026-11-20T10:00:00.000Z',
                      hw_id: 'FAL-1',
                      fuse_state: 'Cerrado',
                      is_voltage_present: true,
                      internal_temperature: 30,
                      supercaps_per: 90,
                      solar_panel: 5,
                      angle_incl: 1,
                    },
                  ],
                },
              ],
            },
          ],
          transformers: [{ id: `${NODE}-T1`, vc: [], pw: [], pf: [], aligned: [] }],
        })
      )
    )
    const user = userEvent.setup()
    openNodeView()

    await user.click(await screen.findByRole('button', { name: `${NODE}-T1` }))

    expect(screen.queryByRole('figure')).not.toBeInTheDocument()
    expect(
      screen.getByText('Este transformador no tiene registros SMAC en este periodo.')
    ).toBeInTheDocument()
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
        return HttpResponse.json(emptyResponse(url))
      })
    )
    const user = userEvent.setup()
    openNodeView()
    await screen.findByText('No hay registros en este periodo.')

    await user.click(screen.getByRole('button', { name: '24 h' }))
    await screen.findByText('No hay registros en este periodo.')
    await user.click(screen.getByRole('button', { name: '30 días' }))
    await screen.findByText('No hay registros en este periodo.')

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
