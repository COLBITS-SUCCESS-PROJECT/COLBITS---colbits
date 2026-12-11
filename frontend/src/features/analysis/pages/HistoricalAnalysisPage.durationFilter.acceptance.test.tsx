/**
 * Acceptance tests — SCRUM-332 · US28 [F-52, F-53, F-54, NF-10] Minimum-duration filter in the fault history charts.
 * Each test maps to an acceptance criterion in docs/specs/analysis/SCRUM-332.md §2.
 * Runs the whole page against the mocked node, fault-history, fault-indicator and transformer services (MSW).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_TOKENS } from '@/mocks/data/nodes.fixtures'
import { faultHistoryOf } from '@/mocks/handlers/history.handlers'
import { useAuthStore } from '@/stores/auth.store'
import { FAULT_HISTORY_ENDPOINT } from '../api/history.api'
import { openHistoryAs, recordHistoryRequests, TEST_TODAY } from './historyTestUtils'

vi.mock('recharts', async (importOriginal) =>
  (await import('@/mocks/recharts.mock')).mockRecharts(importOriginal)
)

const NORTH_NODES = ['ND04821A07', 'ND01120A02', 'ND06102B03', 'ND07740D02']
const TREND = 'Tendencia de fallas en el tiempo'
const PHASE = 'Distribución por clasificación de fases'
const TREND_SUBTITLE = 'Aperturas de fusible y ausencias de tensión por día'
const PHASE_SUBTITLE = 'Fallas contadas según las fases distintas afectadas'
const SWITCH = 'Filtro de duración mínima'

type History = ReturnType<typeof faultHistoryOf>

/** What the mock answers to a request of the north user, with or without the filter. */
function expectedFor(params: URLSearchParams | undefined, minDurationFilter: boolean): History {
  const query = params ?? new URLSearchParams()
  // `to` is the midnight after the last day.
  const lastDay = new Date(`${query.get('to')?.slice(0, 10) ?? ''}T00:00:00Z`)
  lastDay.setUTCDate(lastDay.getUTCDate() - 1)
  return faultHistoryOf(
    NORTH_NODES,
    query.get('from')?.slice(0, 10) ?? '',
    lastDay.toISOString().slice(0, 10),
    minDurationFilter
  )
}

const latest = (requests: URLSearchParams[]) => requests[requests.length - 1]
const card = (name: string) => within(screen.getByRole('region', { name }))
const column = (index: number) =>
  within(screen.getByRole('table', { name: 'Fallas por intervalo' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => Number(row.children[index]?.textContent))
const phaseLabel = ({ phase_distribution: phases }: History) =>
  `Monofásicas ${phases.single_phase}, bifásicas ${phases.two_phase}, trifásicas ${phases.three_phase}`
const switchFilter = () => userEvent.click(screen.getByRole('switch', { name: SWITCH }))

describe('SCRUM-332 · US28 — minimum-duration filter in the fault history charts', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TEST_TODAY)
  })
  afterEach(async () => {
    // Unmount first: switching the language back must not update a page that is still on screen.
    cleanup()
    vi.useRealTimers()
    server.events.removeAllListeners()
    server.resetHandlers()
    useAuthStore.getState().clearAuth()
    await i18n.changeLanguage('es-CO')
  })
  afterAll(() => server.close())

  it('AC1 (F-53, F-54): with the filter on, the charts count only the longer faults and say so', async () => {
    const requests = recordHistoryRequests()
    await openHistoryAs(MOCK_TOKENS.NORTH)
    const all = expectedFor(requests[0], false)
    const long = expectedFor(requests[0], true)
    expect(long.totals.fuse_faults).toBeLessThan(all.totals.fuse_faults)

    await switchFilter()

    await waitFor(() => expect(latest(requests)?.get('min_duration_filter')).toBe('true'))
    await waitFor(() => expect(column(1)).toEqual(long.series.map((point) => point.fuse_faults)))
    expect(column(2)).toEqual(all.series.map((point) => point.voltage_alarms))
    expect(
      card(TREND).getByText(`${TREND_SUBTITLE} · solo aperturas de más de 1 min`)
    ).toBeVisible()
    expect(card(PHASE).getByText(`${PHASE_SUBTITLE} · solo fallas de más de 1 min`)).toBeVisible()
    expect(card(PHASE).getByRole('img', { name: phaseLabel(long) })).toBeInTheDocument()
  })

  it('AC1 (F-54): with the filter on and no fault longer than the threshold, the phase card says so', async () => {
    server.use(
      http.get(`*${FAULT_HISTORY_ENDPOINT}`, ({ request }) => {
        const params = new URL(request.url).searchParams
        const isOn = params.get('min_duration_filter') === 'true'
        const body = expectedFor(params, isOn)
        if (!isOn) return HttpResponse.json(body)
        const none = { single_phase: 0, two_phase: 0, three_phase: 0, unclassified: 0 }
        return HttpResponse.json({ ...body, phase_distribution: none })
      })
    )
    await openHistoryAs(MOCK_TOKENS.NORTH)

    await switchFilter()

    expect(
      await card(PHASE).findByText('No hay fallas de más de 1 min en este periodo y alcance.')
    ).toBeVisible()
  })

  it('AC2 (F-52): with the filter off every fault counts, and switching it off restores the full counts', async () => {
    const requests = recordHistoryRequests()
    await openHistoryAs(MOCK_TOKENS.NORTH)
    const all = expectedFor(requests[0], false)
    expect(requests[0]?.has('min_duration_filter')).toBe(false)
    expect(column(1)).toEqual(all.series.map((point) => point.fuse_faults))
    expect(card(TREND).getByText(TREND_SUBTITLE)).toBeVisible()

    await switchFilter()
    await card(TREND).findByText(`${TREND_SUBTITLE} · solo aperturas de más de 1 min`)
    await switchFilter()

    await waitFor(() => expect(column(1)).toEqual(all.series.map((point) => point.fuse_faults)))
    expect(card(TREND).getByText(TREND_SUBTITLE)).toBeVisible()
    expect(card(PHASE).getByText(PHASE_SUBTITLE)).toBeVisible()
    expect(card(PHASE).getByRole('img', { name: phaseLabel(all) })).toBeInTheDocument()
  })

  it('AC3 (NF-10): the cards show the threshold that the service applied', async () => {
    server.use(
      http.get(`*${FAULT_HISTORY_ENDPOINT}`, ({ request }) => {
        const params = new URL(request.url).searchParams
        const body = expectedFor(params, params.get('min_duration_filter') === 'true')
        const fiveMinutes = { ...body.minimum_duration_filter, threshold_minutes: 5 }
        return HttpResponse.json({
          ...body,
          minimum_duration_filter: { ...fiveMinutes, threshold_seconds: 300 },
        })
      })
    )
    await openHistoryAs(MOCK_TOKENS.NORTH)

    await switchFilter()

    expect(
      await card(TREND).findByText(`${TREND_SUBTITLE} · solo aperturas de más de 5 min`)
    ).toBeVisible()
    expect(card(PHASE).getByText(`${PHASE_SUBTITLE} · solo fallas de más de 5 min`)).toBeVisible()
  })

  it('AC5: the filter texts of both cards speak English when the user switches language', async () => {
    await openHistoryAs(MOCK_TOKENS.NORTH)
    await switchFilter()
    await card(TREND).findByText(`${TREND_SUBTITLE} · solo aperturas de más de 1 min`)

    await act(() => i18n.changeLanguage('en'))

    expect(
      screen.getByText(
        'Fuse openings and voltage absences per day · only openings longer than 1 min'
      )
    ).toBeVisible()
    expect(
      screen.getByText('Faults counted by distinct phases affected · only faults longer than 1 min')
    ).toBeVisible()
  })
})
