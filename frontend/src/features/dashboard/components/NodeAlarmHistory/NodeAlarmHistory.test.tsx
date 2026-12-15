/**
 * Acceptance tests — [F-43, F-74] Alarm history tab of the node view (SCRUM-326): the accumulated
 * communication inactivity of the node (union of the silences of its devices, not their sum), the
 * inactivity of each device and the faults and alarms of the node. Runs against MSW.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_TOKENS } from '@/mocks/data/nodes.fixtures'
import { useAuthStore, type AuthUser } from '@/stores/auth.store'
import { formatDuration } from '@/utils/formatDateTime'
import { NODES_ENDPOINT } from '../../api/nodes.api'
import type { NodeAlarmsResponseDto } from '../../api/nodeAlarms.dto'
import { NodeAlarmHistory } from './NodeAlarmHistory'

const USER: AuthUser = { id: 'u1', name: 'Consulta', email: 'c@colbits.test', role: 'VIEWER' }
const NODE = 'ND04821A07'
const NOT_FOUND = 404
const SERVER_ERROR = 500
const es = (minutes: number) => formatDuration(minutes, 'es-CO')

/** A Falcon silent 10:00-14:00 and the SMAC 12:00-16:00: 6 h of node inactivity, not 8 h. */
const RESPONSE: NodeAlarmsResponseDto = {
  node: NODE,
  from: '2026-09-01T00:00:00.000Z',
  to: '2026-10-01T00:00:00.000Z',
  alarms: [
    {
      id: '12:2026-09-27T20:41:00.000Z',
      type: 'FUSE_OPENING',
      classification: 'BIPHASIC',
      source_id: `${NODE}-A-R, ${NODE}-A-S`,
      channel: null,
      start: '2026-09-27T20:41:00.000Z',
      end: null,
      duration_minutes: 23,
    },
    {
      id: `PHASE_LOSS:${NODE}-T1:A:2026-09-19T17:55:00.000Z`,
      type: 'PHASE_LOSS',
      classification: null,
      source_id: `${NODE}-T1`,
      channel: 'A',
      start: '2026-09-19T17:55:00.000Z',
      end: '2026-09-19T19:21:00.000Z',
      duration_minutes: 86,
    },
    {
      id: `FREE_FALL:${NODE}-A-S:2026-09-12T08:00:00.000Z`,
      type: 'FREE_FALL',
      classification: null,
      source_id: `${NODE}-A-S`,
      channel: null,
      start: '2026-09-12T08:00:00.000Z',
      end: '2026-09-12T09:35:00.000Z',
      duration_minutes: 95,
    },
  ],
  devices: [
    {
      hw_id: 'FAL-00409',
      source_id: `${NODE}-A-R`,
      kind: 'FALCON',
      periods: [{ start: '2026-09-10T10:00:00.000Z', end: '2026-09-10T14:00:00.000Z' }],
    },
    {
      hw_id: 'FAL-00410',
      source_id: `${NODE}-A-S`,
      kind: 'FALCON',
      periods: [],
    },
    {
      hw_id: 'SMA-00218',
      source_id: `${NODE}-T1`,
      kind: 'SMAC',
      periods: [{ start: '2026-09-10T12:00:00.000Z', end: '2026-09-10T16:00:00.000Z' }],
    },
  ],
}

function answerWith(response: NodeAlarmsResponseDto | number) {
  server.use(
    http.get(`*${NODES_ENDPOINT}/:name/alarms`, () =>
      typeof response === 'number'
        ? HttpResponse.json({ status: response }, { status: response })
        : HttpResponse.json(response)
    )
  )
}

function openAlarmHistory() {
  useAuthStore.getState().setSession(USER, MOCK_TOKENS.NORTH)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <NodeAlarmHistory nodeId={NODE} />
    </QueryClientProvider>
  )
}

describe('NodeAlarmHistory (F-43, F-74)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(async () => {
    useAuthStore.getState().clearAuth()
    await i18n.changeLanguage('es-CO')
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => server.close())

  it('F-74: the node total is the union of the device silences, so an overlap counts once', async () => {
    answerWith(RESPONSE)
    openAlarmHistory()

    const summary = await screen.findByRole('region', {
      name: 'Inactividad de comunicación acumulada',
    })
    expect(within(summary).getByText(`${es(6 * 60)} · últimos 30 días`)).toBeInTheDocument()
    expect(within(summary).queryByText(new RegExp(es(8 * 60)))).not.toBeInTheDocument()
  })

  it('F-43: lists every device with its own inactivity, the ones that reported normally included', async () => {
    answerWith(RESPONSE)
    openAlarmHistory()

    const perDevice = await screen.findByRole('list', { name: 'Inactividad por dispositivo' })
    const rows = within(perDevice).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      `Falcon FAL-00409 · ${NODE}-A-R${es(4 * 60)}`,
      `Falcon FAL-00410 · ${NODE}-A-S${es(0)}`,
      `SMAC SMA-00218 · ${NODE}-T1${es(4 * 60)}`,
    ])
  })

  it('lists the faults and alarms with their classification, state, source and SMAC channel', async () => {
    answerWith(RESPONSE)
    openAlarmHistory()

    const list = await screen.findByRole('region', { name: 'Historial de alarmas de este nodo' })
    const [fuseFault, phaseLoss] = within(list).getAllByRole('listitem')

    expect(within(fuseFault).getByText('Bifásica')).toBeInTheDocument()
    expect(within(fuseFault).getByText('Abierta')).toBeInTheDocument()
    expect(within(fuseFault).getByText(`Duración ${es(23)} · sigue abierta`)).toBeInTheDocument()

    expect(within(phaseLoss).getByText('Resuelta')).toBeInTheDocument()
    expect(
      within(phaseLoss).getByText(/Pérdida de fase · ND04821A07-T1 · Canal A/)
    ).toBeInTheDocument()
  })

  it('F-74: lists the device alarms too, with no phase classification', async () => {
    answerWith(RESPONSE)
    openAlarmHistory()

    const list = await screen.findByRole('region', { name: 'Historial de alarmas de este nodo' })
    const freeFall = within(list).getAllByRole('listitem')[2]

    expect(
      within(freeFall).getByText(`Caída libre o movimiento anormal · ${NODE}-A-S`)
    ).toBeInTheDocument()
    expect(within(freeFall).getByText('Resuelta')).toBeInTheDocument()
    expect(within(freeFall).queryByText(/fásica/)).not.toBeInTheDocument()
  })

  it('says so when the node has no faults, alarms nor devices in the period', async () => {
    answerWith({ ...RESPONSE, alarms: [], devices: [] })
    openAlarmHistory()

    expect(await screen.findByText('No hay fallas ni alarmas en este periodo.')).toBeInTheDocument()
    expect(screen.getByText(`${es(0)} · últimos 30 días`)).toBeInTheDocument()
  })

  it('offers a retry on a server error', async () => {
    answerWith(SERVER_ERROR)
    openAlarmHistory()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo cargar el historial de alarmas.'
    )
    expect(screen.getByRole('button', { name: i18n.t('dashboard:nodeDetail.retry') })).toBeVisible()
  })

  it('does not offer a retry for a node outside the scope (F-10)', async () => {
    answerWith(NOT_FOUND)
    openAlarmHistory()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(i18n.t('dashboard:nodeView.notFound'))
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
  })
})
