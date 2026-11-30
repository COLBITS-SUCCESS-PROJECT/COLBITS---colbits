import { describe, it, expect } from 'vitest'
import { chartRows, hasRecords, metricValue, rangeOf, replacementsOf } from './nodeTelemetry.rules'
import type { FuseSeries, TelemetryPoint } from './nodeTelemetry.types'

function point(minute: number, overrides: Partial<TelemetryPoint> = {}): TelemetryPoint {
  return {
    at: new Date(Date.UTC(2026, 9, 29, 12, minute)),
    deviceId: 'FAL-1',
    state: 'CLOSED',
    hasVoltage: true,
    temperature: 30,
    supercapsPercent: 88,
    solarPanel: 5,
    inclination: 2,
    ...overrides,
  }
}

const fuse = (id: string, points: TelemetryPoint[]): FuseSeries => ({ id, phase: 'R', points })

describe('rangeOf', () => {
  it('ends at the current minute and spans the window', () => {
    const now = new Date('2026-10-29T12:34:56.789Z')

    const { from, to } = rangeOf('24h', now)

    expect(to.toISOString()).toBe('2026-10-29T12:34:00.000Z')
    expect(from.toISOString()).toBe('2026-10-28T12:34:00.000Z')
    expect(rangeOf('7d', now).from.toISOString()).toBe('2026-10-22T12:34:00.000Z')
    expect(rangeOf('30d', now).from.toISOString()).toBe('2026-09-29T12:34:00.000Z')
  })
})

describe('metricValue', () => {
  it('maps fuse state and voltage presence to 1 / 0 and keeps unknown as null', () => {
    expect(metricValue(point(0), 'state')).toBe(1)
    expect(metricValue(point(0, { state: 'OPEN' }), 'state')).toBe(0)
    expect(metricValue(point(0, { state: 'UNKNOWN' }), 'state')).toBeNull()
    expect(metricValue(point(0), 'voltage')).toBe(1)
    expect(metricValue(point(0, { hasVoltage: false }), 'voltage')).toBe(0)
    expect(metricValue(point(0, { hasVoltage: null }), 'voltage')).toBeNull()
  })

  it('reads the measured variables as they are', () => {
    expect(metricValue(point(0), 'temperature')).toBe(30)
    expect(metricValue(point(0), 'supercaps')).toBe(88)
    expect(metricValue(point(0), 'solar')).toBe(5)
    expect(metricValue(point(0), 'inclination')).toBe(2)
  })
})

describe('chartRows', () => {
  it('joins the fuses by time, oldest first', () => {
    const rows = chartRows(
      [
        fuse('A-R', [point(10, { temperature: 31 }), point(0, { temperature: 30 })]),
        fuse('A-S', [point(10, { temperature: 41 })]),
      ],
      'temperature'
    )

    expect(rows.map((row) => row['A-R'])).toEqual([30, 31])
    expect(rows[1]['A-S']).toBe(41)
    expect(rows[0]['A-S']).toBeUndefined()
  })
})

describe('replacementsOf', () => {
  it('reports where the Falcon of a fuse changed, keeping one continuous series', () => {
    const series = fuse('A-R', [
      point(0, { deviceId: 'FAL-OLD' }),
      point(10, { deviceId: 'FAL-OLD' }),
      point(20, { deviceId: 'FAL-NEW' }),
    ])

    expect(replacementsOf(series)).toEqual([
      {
        fuseId: 'A-R',
        at: series.points[2].at,
        previousDeviceId: 'FAL-OLD',
        newDeviceId: 'FAL-NEW',
      },
    ])
    expect(chartRows([series], 'state')).toHaveLength(3)
  })

  it('reports nothing when the device never changed', () => {
    expect(replacementsOf(fuse('A-R', [point(0), point(10)]))).toEqual([])
  })
})

describe('hasRecords', () => {
  it('is false when no fuse reported anything', () => {
    expect(hasRecords([fuse('A-R', [])])).toBe(false)
    expect(hasRecords([fuse('A-R', []), fuse('A-S', [point(0)])])).toBe(true)
  })
})
