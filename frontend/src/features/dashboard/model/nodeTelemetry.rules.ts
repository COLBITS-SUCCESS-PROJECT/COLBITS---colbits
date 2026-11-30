/** Rules of the node view charts: time windows, chart rows and device replacements (F-72, F-75). */
import type {
  DeviceReplacement,
  FalconMetric,
  FuseSeries,
  SmacMetric,
  SmacPoint,
  TelemetryPoint,
  TimeWindow,
} from './nodeTelemetry.types'

const HOUR_MS = 3_600_000
const WINDOW_HOURS: Record<TimeWindow, number> = { '24h': 24, '7d': 7 * 24, '30d': 30 * 24 }
const MINUTE_MS = 60_000

/** [from, to] of a window ending now; `now` is cut to the minute so the query key stays stable. */
export function rangeOf(window: TimeWindow, now: Date): { from: Date; to: Date } {
  const to = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS)
  return { from: new Date(to.getTime() - WINDOW_HOURS[window] * HOUR_MS), to }
}

/** Value a point gives to a metric. Fuse state and voltage presence are 1 (closed / present) or 0. */
export function metricValue(point: TelemetryPoint, metric: FalconMetric): number | null {
  switch (metric) {
    case 'state':
      return point.state === 'UNKNOWN' ? null : point.state === 'CLOSED' ? 1 : 0
    case 'voltage':
      return point.hasVoltage === null ? null : point.hasVoltage ? 1 : 0
    case 'temperature':
      return point.temperature
    case 'supercaps':
      return point.supercapsPercent
    case 'solar':
      return point.solarPanel
    case 'inclination':
      return point.inclination
  }
}

/** One chart row: the time and one value per fuse id. */
export type ChartRow = { time: number } & Record<string, number | null>

/** Joins the series of several fuses into rows by time, oldest first. */
export function chartRows(fuses: FuseSeries[], metric: FalconMetric): ChartRow[] {
  const byTime = new Map<number, ChartRow>()
  for (const fuse of fuses) {
    for (const point of fuse.points) {
      const time = point.at.getTime()
      const row = byTime.get(time) ?? ({ time } as ChartRow)
      row[fuse.id] = metricValue(point, metric)
      byTime.set(time, row)
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

/**
 * Where the device of a fuse or transformer changed. The series stays one line: the history follows
 * the element (custom_id), not the device (F-75).
 */
export function replacementsOf(element: {
  id: string
  points: Array<{ at: Date; deviceId: string }>
}): DeviceReplacement[] {
  const found: DeviceReplacement[] = []
  for (let i = 1; i < element.points.length; i += 1) {
    const previous = element.points[i - 1]
    const current = element.points[i]
    if (previous.deviceId !== current.deviceId) {
      found.push({
        elementId: element.id,
        at: current.at,
        previousDeviceId: previous.deviceId,
        newDeviceId: current.deviceId,
      })
    }
  }
  return found
}

export function hasRecords(elements: Array<{ points: unknown[] }>): boolean {
  return elements.some((element) => element.points.length > 0)
}

/** Sum of the three phases; null when a phase is missing, so a partial total is never drawn. */
function threePhaseTotal(a: number | null, b: number | null, c: number | null): number | null {
  return a === null || b === null || c === null ? null : a + b + c
}

/** Lines of each SMAC chart, in drawing order. The key is the data key of the line in the rows. */
export const SMAC_LINES: Record<
  SmacMetric,
  Array<{ key: string; value: (point: SmacPoint) => number | null }>
> = {
  voltage: [
    { key: 'phaseA', value: (p) => p.voltageA },
    { key: 'phaseB', value: (p) => p.voltageB },
    { key: 'phaseC', value: (p) => p.voltageC },
  ],
  current: [
    { key: 'phaseA', value: (p) => p.currentA },
    { key: 'phaseB', value: (p) => p.currentB },
    { key: 'phaseC', value: (p) => p.currentC },
    { key: 'neutral', value: (p) => p.currentNeutral },
  ],
  power: [
    {
      key: 'active',
      value: (p) => threePhaseTotal(p.activePowerA, p.activePowerB, p.activePowerC),
    },
    {
      key: 'reactive',
      value: (p) => threePhaseTotal(p.reactivePowerA, p.reactivePowerB, p.reactivePowerC),
    },
    {
      key: 'apparent',
      value: (p) => threePhaseTotal(p.apparentPowerA, p.apparentPowerB, p.apparentPowerC),
    },
  ],
  powerFactor: [
    { key: 'phaseA', value: (p) => p.powerFactorA },
    { key: 'phaseB', value: (p) => p.powerFactorB },
    { key: 'phaseC', value: (p) => p.powerFactorC },
  ],
  load: [
    { key: 'load', value: (p) => p.loadPercent },
    { key: 'currentUnbalance', value: (p) => p.currentUnbalancePercent },
    { key: 'voltageUnbalance', value: (p) => p.voltageUnbalancePercent },
  ],
}

/** Rows of one SMAC chart, oldest first: the time and one value per line of the metric. */
export function smacRows(points: SmacPoint[], metric: SmacMetric): ChartRow[] {
  return points
    .map((point) => {
      const row = { time: point.at.getTime() } as ChartRow
      for (const line of SMAC_LINES[metric]) row[line.key] = line.value(point)
      return row
    })
    .sort((a, b) => a.time - b.time)
}
