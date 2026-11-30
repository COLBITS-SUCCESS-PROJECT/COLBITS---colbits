/** Rules of the node view charts: time windows, chart rows and device replacements (F-72). */
import type {
  DeviceReplacement,
  FalconMetric,
  FuseSeries,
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

/** Where the Falcon of a fuse changed. The series stays one line: the history follows the fuse, not the device. */
export function replacementsOf(fuse: FuseSeries): DeviceReplacement[] {
  const found: DeviceReplacement[] = []
  for (let i = 1; i < fuse.points.length; i += 1) {
    const previous = fuse.points[i - 1]
    const current = fuse.points[i]
    if (previous.deviceId !== current.deviceId) {
      found.push({
        fuseId: fuse.id,
        at: current.at,
        previousDeviceId: previous.deviceId,
        newDeviceId: current.deviceId,
      })
    }
  }
  return found
}

export function hasRecords(fuses: FuseSeries[]): boolean {
  return fuses.some((fuse) => fuse.points.length > 0)
}
