/** MSW handler for the transformer indicators (US22) — the aggregation of backend/src/history/transformer-indicators.ts over the mock SMAC readings of the caller's scope. */
import { http, HttpResponse } from 'msw'
import { TRANSFORMER_INDICATORS_ENDPOINT } from '@/features/analysis/api/transformers.api'
import type {
  TransformerBucketDto,
  TransformerExceedancesDto,
  TransformerIndicatorDto,
  TransformerIndicatorsResponseDto,
  TransformerMetricGroupDto,
  TransformerMetricStatsDto,
  TransformerThresholdsDto,
} from '@/features/analysis/api/transformers.dto'
import { dayNumber } from '../data/history.fixtures'
import { MOCK_SCOPES, NODE_FIXTURES } from '../data/nodes.fixtures'
import { isTokenRevoked } from '../data/revokedTokens'
import {
  smacReadingsOf,
  TRANSFORMER_FIXTURES,
  type SmacReadingFixture,
} from '../data/transformers.fixtures'
import { bearerToken } from './bearerToken'

const UNAUTHORIZED = 401
const BAD_REQUEST = 400
const MS_PER_DAY = 86_400_000
const MAX_DAILY_DAYS = 62
const DAYS_PER_WEEK = 7
const DECIMALS = 100
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** The date and scope parameters of GET /history: the backend answers 400 to any other one. */
const ALLOWED_PARAMS = new Set(['from', 'to', 'zone_id', 'substation_id', 'circuit_id', 'node'])

/** NF-22 defaults of the backend; SMAC_CURRENT_UNBALANCE_PERCENT is unset on the VPS (TD-10). */
export const MOCK_TRANSFORMER_THRESHOLDS: TransformerThresholdsDto = {
  overload_percent: 90,
  voltage_unbalance_percent: 2,
  current_unbalance_percent: null,
}

type MockNode = (typeof NODE_FIXTURES)[number]

const problem = (status: number, title: string, detail: string) =>
  HttpResponse.json({ title, detail, status }, { status })

const isoDay = (dayNo: number) => new Date(dayNo * MS_PER_DAY).toISOString().slice(0, 10)
const bogotaStart = (day: string) => `${day}T05:00:00.000Z`

function statsOf(values: number[]): TransformerMetricStatsDto {
  if (values.length === 0) return { avg: null, max: null, min: null, count: 0 }
  const average = values.reduce((sum, value) => sum + value, 0) / values.length
  return {
    avg: Math.round(average * DECIMALS) / DECIMALS,
    max: Math.max(...values),
    min: Math.min(...values),
    count: values.length,
  }
}

function groupOf(readings: SmacReadingFixture[]): TransformerMetricGroupDto {
  return {
    reading_count: readings.length,
    load_percent: statsOf(readings.map((reading) => reading.loadPercent)),
    vuf_percent: statsOf(readings.map((reading) => reading.vufPercent)),
    cuf_percent: statsOf(readings.map((reading) => reading.cufPercent)),
  }
}

/** Readings strictly above each threshold, as the backend counts them. */
function exceedancesOf(
  readings: SmacReadingFixture[],
  thresholds: TransformerThresholdsDto
): TransformerExceedancesDto {
  const current = thresholds.current_unbalance_percent
  const above = (pick: (reading: SmacReadingFixture) => number, limit: number) =>
    readings.filter((reading) => pick(reading) > limit).length
  return {
    overload: above((reading) => reading.loadPercent, thresholds.overload_percent),
    voltage_unbalance: above((reading) => reading.vufPercent, thresholds.voltage_unbalance_percent),
    current_unbalance: current === null ? null : above((reading) => reading.cufPercent, current),
  }
}

/** Highest first; a missing value goes last. */
const descending = (a: number | null, b: number | null) =>
  (b ?? Number.NEGATIVE_INFINITY) - (a ?? Number.NEGATIVE_INFINITY) || 0

const byCriticality = (a: TransformerIndicatorDto, b: TransformerIndicatorDto) =>
  Number(b.has_data) - Number(a.has_data) ||
  descending(a.load_percent.max, b.load_percent.max) ||
  descending(a.vuf_percent.max, b.vuf_percent.max) ||
  descending(a.cuf_percent.max, b.cuf_percent.max) ||
  a.id.localeCompare(b.id)

function bucketsOf(days: string[], readings: SmacReadingFixture[]): TransformerBucketDto[] {
  const step = days.length <= MAX_DAILY_DAYS ? 1 : DAYS_PER_WEEK
  const first = dayNumber(days[0] ?? '')
  const last = first + days.length
  const sinceMonday = step === 1 ? 0 : (new Date(days[0] ?? '').getUTCDay() + 6) % DAYS_PER_WEEK
  const buckets: TransformerBucketDto[] = []
  for (let start = first - sinceMonday; start < last; start += step) {
    const [from, to] = [bogotaStart(isoDay(start)), bogotaStart(isoDay(start + step))]
    const inside = readings.filter(
      (reading) => reading.recordedAt >= from && reading.recordedAt < to
    )
    buckets.push({
      start: from,
      end: to,
      is_partial: start < first || start + step > last,
      ...groupOf(inside),
    })
  }
  return buckets
}

/** What GET /history/transformers answers for these nodes and inclusive Bogotá days. */
export function transformerIndicatorsOf(
  nodes: MockNode[],
  from: string,
  to: string,
  thresholds: TransformerThresholdsDto = MOCK_TRANSFORMER_THRESHOLDS
): TransformerIndicatorsResponseDto {
  const days = Array.from({ length: dayNumber(to) - dayNumber(from) + 1 }, (_, index) =>
    isoDay(dayNumber(from) + index)
  )
  const all: SmacReadingFixture[] = []
  const transformers = TRANSFORMER_FIXTURES.flatMap((transformer) => {
    const node = nodes.find((candidate) => candidate.name === transformer.node)
    if (!node) return []
    const readings = days.flatMap((day) => smacReadingsOf(transformer, day))
    all.push(...readings)
    return [
      {
        id: transformer.id,
        node: node.name,
        circuit_id: node.circuit?.id ?? 0,
        circuit_name: node.circuit?.name ?? '',
        substation_id: node.substation?.id ?? 0,
        substation_name: node.substation?.name ?? '',
        has_data: readings.length > 0,
        ...groupOf(readings),
        exceedances: exceedancesOf(readings, thresholds),
      },
    ]
  })

  return {
    generated_at: new Date().toISOString(),
    from: bogotaStart(from),
    to: bogotaStart(isoDay(dayNumber(to) + 1)),
    timezone: 'America/Bogota',
    interval: days.length <= MAX_DAILY_DAYS ? 'day' : 'week',
    filters: [],
    thresholds,
    summary: {
      ...groupOf(all),
      exceedances: exceedancesOf(all, thresholds),
      transformer_count: transformers.length,
      transformers_with_data: transformers.filter((transformer) => transformer.has_data).length,
    },
    series: bucketsOf(days, all),
    transformers: transformers.sort(byCriticality),
  }
}

/** Nodes the token may see, narrowed by the request's scope filters. */
export function transformerNodesOf(token: string, params: URLSearchParams): MockNode[] {
  const scope = MOCK_SCOPES[token] ?? null
  const id = (place: { id: number } | null | undefined) => String(place?.id)
  const wanted = (key: string, value: string) => !params.has(key) || params.get(key) === value
  return NODE_FIXTURES.filter(
    (node) =>
      (scope === null || scope.includes(node.name)) &&
      wanted('zone_id', id(node.zone)) &&
      wanted('substation_id', id(node.substation)) &&
      wanted('circuit_id', id(node.circuit)) &&
      wanted('node', node.name)
  )
}

export const transformersHandlers = [
  http.get(`*${TRANSFORMER_INDICATORS_ENDPOINT}`, ({ request }) => {
    const token = bearerToken(request)
    if (!(token in MOCK_SCOPES) || isTokenRevoked(token)) {
      return problem(UNAUTHORIZED, 'Unauthorized', 'Missing or invalid access token')
    }
    const params = new URL(request.url).searchParams
    const unknown = [...params.keys()].find((key) => !ALLOWED_PARAMS.has(key))
    if (unknown) return problem(BAD_REQUEST, 'Bad Request', `Unknown query parameter "${unknown}"`)
    const from = params.get('from')?.slice(0, 10) ?? ''
    const end = params.get('to')?.slice(0, 10) ?? ''
    const to = ISO_DATE.test(end) ? isoDay(dayNumber(end) - 1) : ''
    if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from > to) {
      return problem(BAD_REQUEST, 'Bad Request', 'from and to must be dates with from < to')
    }
    return HttpResponse.json(transformerIndicatorsOf(transformerNodesOf(token, params), from, to))
  }),
]
