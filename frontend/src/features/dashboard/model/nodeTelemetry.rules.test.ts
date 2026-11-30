import { describe, it, expect } from 'vitest'
import {
  chartRows,
  hasRecords,
  metricValue,
  rangeOf,
  replacementsOf,
  smacRows,
} from './nodeTelemetry.rules'
import type { FuseSeries, SmacPoint, TelemetryPoint } from './nodeTelemetry.types'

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
        elementId: 'A-R',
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

function smacPoint(minute: number, overrides: Partial<SmacPoint> = {}): SmacPoint {
  return {
    at: new Date(Date.UTC(2026, 9, 29, 12, minute)),
    deviceId: 'SMA-1',
    voltageA: 127,
    voltageB: 126,
    voltageC: 128,
    currentA: 40,
    currentB: 41,
    currentC: 42,
    currentNeutral: 3,
    activePowerA: 1000,
    activePowerB: 1100,
    activePowerC: 1200,
    reactivePowerA: 100,
    reactivePowerB: 110,
    reactivePowerC: 120,
    apparentPowerA: 1005,
    apparentPowerB: 1105,
    apparentPowerC: 1206,
    powerFactorA: 0.99,
    powerFactorB: 0.98,
    powerFactorC: 0.97,
    loadPercent: 60,
    currentUnbalancePercent: 5,
    voltageUnbalancePercent: 1,
    ...overrides,
  }
}

describe('smacRows', () => {
  it('gives one line per phase for voltages and currents (neutral included), oldest first', () => {
    const voltages = smacRows([smacPoint(10), smacPoint(0, { voltageB: null })], 'voltage')

    expect(voltages).toEqual([
      { time: Date.UTC(2026, 9, 29, 12, 0), phaseA: 127, phaseB: null, phaseC: 128 },
      { time: Date.UTC(2026, 9, 29, 12, 10), phaseA: 127, phaseB: 126, phaseC: 128 },
    ])
    expect(smacRows([smacPoint(0)], 'current')[0]).toMatchObject({ neutral: 3 })
  })

  it('totals the three phases of each power, and leaves a partial total empty', () => {
    const [complete, partial] = smacRows(
      [smacPoint(0), smacPoint(10, { apparentPowerC: null })],
      'power'
    )

    expect(complete).toMatchObject({ active: 3300, reactive: 330, apparent: 3316 })
    expect(partial.apparent).toBeNull()
  })

  it('reads power factor per phase and load with both unbalances', () => {
    expect(smacRows([smacPoint(0)], 'powerFactor')[0]).toMatchObject({
      phaseA: 0.99,
      phaseB: 0.98,
      phaseC: 0.97,
    })
    expect(smacRows([smacPoint(0)], 'load')[0]).toMatchObject({
      load: 60,
      currentUnbalance: 5,
      voltageUnbalance: 1,
    })
  })

  it('F-75: a SMAC replacement is reported on the transformer, keeping one series', () => {
    const transformer = {
      id: 'T1',
      points: [smacPoint(0, { deviceId: 'SMA-OLD' }), smacPoint(10, { deviceId: 'SMA-NEW' })],
    }

    expect(replacementsOf(transformer)).toEqual([
      {
        elementId: 'T1',
        at: transformer.points[1].at,
        previousDeviceId: 'SMA-OLD',
        newDeviceId: 'SMA-NEW',
      },
    ])
    expect(smacRows(transformer.points, 'voltage')).toHaveLength(2)
  })
})
