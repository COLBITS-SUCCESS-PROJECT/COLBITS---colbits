/**
 * Acceptance tests — SCRUM-324 · US22 [F-71] Transformer load and imbalance indicators.
 * Each test maps to an acceptance criterion in docs/specs/analysis/SCRUM-324.md §2.
 * Runs the whole page against the mocked node, fault-history, fault-indicator and transformer services (MSW).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import i18n from '@/i18n'
import { server } from '@/mocks/server'
import { MOCK_TOKENS } from '@/mocks/data/nodes.fixtures'
import {
  MOCK_TRANSFORMER_THRESHOLDS,
  transformerIndicatorsOf,
  transformerNodesOf,
} from '@/mocks/handlers/transformers.handlers'
import { useAuthStore } from '@/stores/auth.store'
import { TRANSFORMER_INDICATORS_ENDPOINT } from '../api/transformers.api'
import type {
  TransformerIndicatorDto,
  TransformerIndicatorsResponseDto,
  TransformerThresholdsDto,
} from '../api/transformers.dto'
import { formatPercent } from '../model/indicatorFormat'
import { RANKING_ROWS } from '../model/indicators.constants'
import { openHistoryAs, recordHistoryRequests, TEST_TODAY } from './historyTestUtils'

vi.mock('recharts', async (importOriginal) =>
  (await import('@/mocks/recharts.mock')).mockRecharts(importOriginal)
)

const LOAD = 'Distribución de carga de transformadores'
const CRITICAL = 'Transformadores críticos'
const ABOVE = 'por encima del umbral'
const EMPTY = 'No hay lecturas de transformadores en este periodo y alcance.'
/** The INACTIVE node of the mocks: its transformer sends no reading. */
const SILENT_TRANSFORMER = 'ND04410C07-T1'

/** Query parameters of every GET /history/transformers the page sent, in order. */
function recordTransformerRequests(): URLSearchParams[] {
  const requests: URLSearchParams[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith(TRANSFORMER_INDICATORS_ENDPOINT)) requests.push(url.searchParams)
  })
  return requests
}

/** What the mock answers to a request of this user, computed apart from the page. */
function expectedFor(
  token: string,
  params: URLSearchParams | undefined,
  thresholds: TransformerThresholdsDto = MOCK_TRANSFORMER_THRESHOLDS
): TransformerIndicatorsResponseDto {
  const query = params ?? new URLSearchParams()
  // `to` is the midnight after the last day.
  const lastDay = new Date(`${query.get('to')?.slice(0, 10) ?? ''}T00:00:00Z`)
  lastDay.setUTCDate(lastDay.getUTCDate() - 1)
  return transformerIndicatorsOf(
    transformerNodesOf(token, query),
    query.get('from')?.slice(0, 10) ?? '',
    lastDay.toISOString().slice(0, 10),
    thresholds
  )
}

const latest = (requests: URLSearchParams[]) => requests[requests.length - 1]
const withReadings = ({ transformers }: TransformerIndicatorsResponseDto) =>
  transformers.filter((transformer) => transformer.has_data)
const card = (name: string) => within(screen.getByRole('region', { name }))
const rowHeadersOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
const columnOf = (table: HTMLElement, index: number) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[index]?.textContent)

/** Text of a value cell: the recorded value, and the hidden mark when it is above its threshold. */
const cellText = (value: number | null, threshold: number | null) =>
  value === null
    ? '—'
    : `${formatPercent(value, 'es-CO')}${threshold !== null && value > threshold ? ABOVE : ''}`

/** Band of a peak load, worked out apart from the page: under 50 %, up to the threshold, above it. */
const bandOf = (peak: number, overload: number) =>
  peak > overload ? 'OVERLOAD' : peak >= 50 ? 'HIGH' : 'OPTIMAL'

function bandCounts(transformers: TransformerIndicatorDto[], overload: number) {
  const counts = { OPTIMAL: 0, HIGH: 0, OVERLOAD: 0 }
  for (const { load_percent: load } of transformers) {
    if (load.max !== null) counts[bandOf(load.max, overload)] += 1
  }
  return counts
}

describe('SCRUM-324 · US22 — transformer load and imbalance indicators', () => {
  beforeAll(() => {
    // jsdom has no modal dialogs; the expanded view only needs them to open and close.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
    server.listen({ onUnhandledRequest: 'error' })
  })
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

  it('AC1 (F-71): shows the recorded peak load, voltage imbalance and current imbalance, most critical first', async () => {
    const requests = recordTransformerRequests()
    await openHistoryAs(MOCK_TOKENS.DEV)
    const table = await screen.findByRole('table', { name: CRITICAL })

    const expected = expectedFor(MOCK_TOKENS.DEV, requests[0])
    const all = withReadings(expected)
    const top = all.slice(0, RANKING_ROWS)
    expect(all.length).toBeGreaterThan(RANKING_ROWS)
    expect(rowHeadersOf(table)).toEqual(top.map((transformer) => transformer.id))
    expect(columnOf(table, 0)).toEqual(top.map(({ load_percent: v }) => cellText(v.max, 90)))
    expect(columnOf(table, 1)).toEqual(top.map(({ vuf_percent: v }) => cellText(v.max, 2)))
    expect(columnOf(table, 2)).toEqual(top.map(({ cuf_percent: v }) => cellText(v.max, null)))
    const peaks = top.map(({ load_percent: load }) => load.max ?? 0)
    expect(peaks).toEqual([...peaks].sort((a, b) => b - a))

    await userEvent.click(card(CRITICAL).getByRole('button', { name: `Ampliar ${CRITICAL}` }))
    const dialog = await screen.findByRole('dialog', { name: CRITICAL })
    const expandedTable = within(dialog).getByRole('table', { name: CRITICAL })
    expect(rowHeadersOf(expandedTable)).toEqual(all.map((transformer) => transformer.id))
  })

  it('AC2 (F-71): counts each transformer in the band of its peak load, the top band from the overload threshold', async () => {
    const requests = recordTransformerRequests()
    await openHistoryAs(MOCK_TOKENS.DEV)
    await screen.findByRole('table', { name: CRITICAL })

    const counts = bandCounts(expectedFor(MOCK_TOKENS.DEV, requests[0]).transformers, 90)
    expect(Object.values(counts).every((count) => count > 0)).toBe(true)
    expect(
      card(LOAD).getByRole('img', {
        name: `Carga óptima ${counts.OPTIMAL}, carga alta ${counts.HIGH}, sobrecarga o riesgo ${counts.OVERLOAD}`,
      })
    ).toBeInTheDocument()
    const items = card(LOAD)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(items[0]).toMatch(new RegExp(`^< 50%  Carga óptima${counts.OPTIMAL}  \\(\\d+%\\)$`))
    expect(items[1]).toMatch(new RegExp(`^50–90%  Carga alta${counts.HIGH}  \\(\\d+%\\)$`))
    expect(items[2]).toMatch(
      new RegExp(`^> 90%  Sobrecarga / riesgo${counts.OVERLOAD}  \\(\\d+%\\)$`)
    )
  })

  it('AC3: marks the values above their threshold with an icon and a text, and no current imbalance without a threshold (TD-10)', async () => {
    await openHistoryAs(MOCK_TOKENS.NORTH)
    const table = await screen.findByRole('table', { name: CRITICAL })

    // The most critical one is the CRITICAL node of the mocks: over 90 % load and 2 % voltage imbalance.
    const [, mostCritical] = within(table).getAllByRole('row')
    if (!mostCritical) throw new Error('The table has no rows')
    const [load, voltage, current] = within(mostCritical).getAllByRole('cell')
    expect(load).toHaveTextContent(ABOVE)
    expect(load?.querySelector('[data-icon="alert"]')).not.toBeNull()
    expect(voltage).toHaveTextContent(ABOVE)
    expect(current).not.toHaveTextContent(ABOVE)
    expect(
      card(CRITICAL).getByText(
        `Umbrales: carga ${formatPercent(90, 'es-CO')}, desbalance de tensión ${formatPercent(2, 'es-CO')}, desbalance de corriente sin umbral configurado.`
      )
    ).toBeVisible()
  })

  it('AC3: with a current-imbalance threshold configured, the current imbalance above it is marked too', async () => {
    const thresholds = { ...MOCK_TRANSFORMER_THRESHOLDS, current_unbalance_percent: 10 }
    const requests = recordTransformerRequests()
    server.use(
      http.get(`*${TRANSFORMER_INDICATORS_ENDPOINT}`, ({ request }) =>
        HttpResponse.json(
          expectedFor(MOCK_TOKENS.NORTH, new URL(request.url).searchParams, thresholds)
        )
      )
    )
    await openHistoryAs(MOCK_TOKENS.NORTH)
    const table = await screen.findByRole('table', { name: CRITICAL })

    const top = withReadings(expectedFor(MOCK_TOKENS.NORTH, requests[0], thresholds))
    const currents = columnOf(table, 2)
    expect(currents).toEqual(
      top.slice(0, RANKING_ROWS).map(({ cuf_percent: v }) => cellText(v.max, 10))
    )
    expect(currents[0]).toMatch(new RegExp(`${ABOVE}$`))
    expect(card(CRITICAL).getByText(/desbalance de corriente 10\s?%\.$/)).toBeVisible()
  })

  it('AC4 (F-65): asks for the same days and deepest element as the charts, never with the minimum-duration filter', async () => {
    const requests = recordTransformerRequests()
    const historyRequests = recordHistoryRequests()
    await openHistoryAs(MOCK_TOKENS.NORTH)
    await screen.findByRole('table', { name: CRITICAL })
    expect(requests[0]?.toString()).toBe(historyRequests[0]?.toString())

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Circuito' }), '1')
    await waitFor(() => expect(latest(requests)?.get('circuit_id')).toBe('1'))
    const circuit = withReadings(expectedFor(MOCK_TOKENS.NORTH, latest(requests)))
    await waitFor(() =>
      expect(rowHeadersOf(screen.getByRole('table', { name: CRITICAL }))).toEqual(
        circuit.map((transformer) => transformer.id)
      )
    )

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Nodo' }), 'ND04821A07')
    await waitFor(() => expect(latest(requests)?.get('node')).toBe('ND04821A07'))
    expect(latest(requests)?.has('circuit_id')).toBe(false)

    const sent = requests.length
    await userEvent.click(screen.getByRole('switch', { name: 'Filtro de duración mínima' }))
    await screen.findByText('Filtro de duración mínima activo: más de 1 min')
    expect(requests).toHaveLength(sent)
    expect(requests.some((request) => request.has('min_duration_filter'))).toBe(false)
  })

  it('AC5: says when the period and scope have no transformer readings', async () => {
    await openHistoryAs(MOCK_TOKENS.NO_SCOPE, false)

    await waitFor(() => expect(card(LOAD).getByText(EMPTY)).toBeVisible())
    expect(card(CRITICAL).getByText(EMPTY)).toBeVisible()
  })

  it('AC5: leaves the transformers without readings out of both cards and says how many there are', async () => {
    const requests = recordTransformerRequests()
    await openHistoryAs(MOCK_TOKENS.DEV)
    await screen.findByRole('table', { name: CRITICAL })

    const silent = expectedFor(MOCK_TOKENS.DEV, requests[0]).transformers.filter(
      (transformer) => !transformer.has_data
    )
    expect(silent.map((transformer) => transformer.id)).toEqual([SILENT_TRANSFORMER])
    expect(
      card(LOAD).getByText('Transformadores sin lecturas de carga en el periodo: 1.')
    ).toBeVisible()
    expect(card(CRITICAL).queryByText(SILENT_TRANSFORMER)).not.toBeInTheDocument()
  })

  it('AC6: when the service fails, each card says so and retrying asks again', async () => {
    const requests = recordTransformerRequests()
    server.use(
      http.get(`*${TRANSFORMER_INDICATORS_ENDPOINT}`, () =>
        HttpResponse.json({ title: 'Error', detail: 'down', status: 500 }, { status: 500 })
      )
    )
    await openHistoryAs(MOCK_TOKENS.NORTH)

    await waitFor(() =>
      expect(card(LOAD).getByRole('alert')).toHaveTextContent('No se pudo cargar')
    )
    expect(card(CRITICAL).getByRole('alert')).toBeVisible()
    server.resetHandlers()
    await userEvent.click(card(CRITICAL).getByRole('button', { name: 'Reintentar' }))

    await screen.findByRole('table', { name: CRITICAL })
    expect(requests.length).toBeGreaterThan(1)
  })

  it('AC7: the transformer cards speak English when the user switches language', async () => {
    await openHistoryAs(MOCK_TOKENS.NORTH)
    await screen.findByRole('table', { name: CRITICAL })

    await act(() => i18n.changeLanguage('en'))

    const load = screen.getByRole('region', { name: 'Transformer load distribution' })
    expect(within(load).getAllByRole('listitem')[2]).toHaveTextContent('> 90% Overload / risk')
    const table = screen.getByRole('table', { name: 'Critical transformers' })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent)
    ).toEqual(['Transformer', 'Peak load', 'Voltage unb.', 'Current unb.'])
    expect(
      screen.getByText(
        'Thresholds: load 90%, voltage imbalance 2%, current imbalance no threshold configured.'
      )
    ).toBeVisible()
  })
})
