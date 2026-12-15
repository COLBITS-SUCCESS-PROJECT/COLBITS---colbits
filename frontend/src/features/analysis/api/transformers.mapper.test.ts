/** Unit — transformer-indicator DTO → domain model (F-71). */
import { describe, it, expect } from 'vitest'
import type {
  TransformerIndicatorDto,
  TransformerIndicatorsResponseDto,
  TransformerMetricStatsDto,
} from './transformers.dto'
import { toTransformerIndicators } from './transformers.mapper'

const NO_VALUES: TransformerMetricStatsDto = { avg: null, max: null, min: null, count: 0 }

function stats(max: number | null): TransformerMetricStatsDto {
  return max === null ? NO_VALUES : { avg: max / 2, max, min: 0, count: 4 }
}

function transformer(
  id: string,
  peaks: [load: number | null, vuf: number | null, cuf: number | null]
): TransformerIndicatorDto {
  const hasData = peaks.some((value) => value !== null)
  return {
    id,
    node: id.slice(0, 10),
    circuit_id: 1,
    circuit_name: 'CTO 1',
    substation_id: 1,
    substation_name: 'S/E NORTE 1',
    has_data: hasData,
    reading_count: hasData ? 4 : 0,
    load_percent: stats(peaks[0]),
    vuf_percent: stats(peaks[1]),
    cuf_percent: stats(peaks[2]),
    exceedances: { overload: 0, voltage_unbalance: 0, current_unbalance: null },
  }
}

function response(transformers: TransformerIndicatorDto[]): TransformerIndicatorsResponseDto {
  const empty = {
    reading_count: 0,
    load_percent: NO_VALUES,
    vuf_percent: NO_VALUES,
    cuf_percent: NO_VALUES,
  }
  return {
    generated_at: '2026-12-10T19:00:00.000Z',
    from: '2026-12-03T05:00:00.000Z',
    to: '2026-12-11T05:00:00.000Z',
    timezone: 'America/Bogota',
    interval: 'day',
    filters: [],
    thresholds: {
      overload_percent: 90,
      voltage_unbalance_percent: 2,
      current_unbalance_percent: null,
    },
    summary: {
      ...empty,
      exceedances: { overload: 0, voltage_unbalance: 0, current_unbalance: null },
      transformer_count: transformers.length,
      transformers_with_data: transformers.filter((t) => t.has_data).length,
    },
    series: [],
    transformers,
  }
}

describe('toTransformerIndicators', () => {
  it('keeps the thresholds, including a current-imbalance threshold that is not set (TD-10)', () => {
    expect(toTransformerIndicators(response([])).thresholds).toEqual({
      overloadPercent: 90,
      voltageUnbalancePercent: 2,
      currentUnbalancePercent: null,
    })
  })

  it('takes the peak of each percentage, as stored, in the order the backend sends', () => {
    const indicators = toTransformerIndicators(
      response([
        transformer('0000200009-T1-3', [80.1, 1.72, 11.62]),
        transformer('0000200002-T1-3', [78.9, 2.04, 10.77]),
        transformer('0000300004-T1-1', [null, null, null]),
      ])
    )

    expect(indicators.transformers).toEqual([
      {
        id: '0000200009-T1-3',
        hasData: true,
        loadPercent: 80.1,
        voltageUnbalancePercent: 1.72,
        currentUnbalancePercent: 11.62,
      },
      {
        id: '0000200002-T1-3',
        hasData: true,
        loadPercent: 78.9,
        voltageUnbalancePercent: 2.04,
        currentUnbalancePercent: 10.77,
      },
      {
        id: '0000300004-T1-1',
        hasData: false,
        loadPercent: null,
        voltageUnbalancePercent: null,
        currentUnbalancePercent: null,
      },
    ])
  })

  it('keeps a missing load reading as null when the imbalance was recorded', () => {
    const [only] = toTransformerIndicators(
      response([transformer('0000100002-T1-2', [null, 0.4, 3.1])])
    ).transformers

    expect(only).toMatchObject({ hasData: true, loadPercent: null, voltageUnbalancePercent: 0.4 })
  })
})
