/** Inactivity totals of the node view (F-43, F-74): silences are clipped to the selected range. */
import type { InactivePeriod } from './inactiveDevices.types'
import type { NodeDeviceInactivity, TimeRange } from './nodeAlarms.types'

const MINUTE_MS = 60_000

/**
 * The part of a silence inside [from, to), as [start, end] in ms, or null when it falls outside.
 * An open silence (end null) lasts until the end of the range.
 */
export function clipPeriod(period: InactivePeriod, range: TimeRange): [number, number] | null {
  const start = Math.max(period.start.getTime(), range.from.getTime())
  const end = Math.min(period.end?.getTime() ?? range.to.getTime(), range.to.getTime())
  return end > start ? [start, end] : null
}

const toMinutes = (ms: number) => Math.round(ms / MINUTE_MS)

/**
 * Union of [start, end] intervals: the ones that overlap or touch are merged, so no instant is
 * counted twice. Disjoint and sorted by start; the input is not modified.
 */
export function mergeIntervals(intervals: readonly [number, number][]): [number, number][] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

/** Minutes covered by the union of the silences inside the range: overlaps count once. */
function unionMinutes(periods: readonly InactivePeriod[], range: TimeRange): number {
  const clipped = periods
    .map((period) => clipPeriod(period, range))
    .filter((interval): interval is [number, number] => interval !== null)
  const ms = mergeIntervals(clipped).reduce((total, [start, end]) => total + (end - start), 0)
  return toMinutes(ms)
}

/** F-43: total silence of one device inside the range (5 h + 3 h + 2 of a 4 h period = 10 h). */
export function deviceInactivityMinutes(device: NodeDeviceInactivity, range: TimeRange): number {
  return unionMinutes(device.periods, range)
}

/**
 * F-74: total accumulated inactivity of the node inside the range: the time during which at least
 * one of its devices was silent. It is the UNION of the silences, not their sum, because the
 * silences of several devices often overlap (a Falcon 10:00-14:00 and the SMAC 12:00-16:00 make
 * 6 h of node inactivity, not 8 h).
 */
export function nodeInactivityMinutes(devices: NodeDeviceInactivity[], range: TimeRange): number {
  return unionMinutes(
    devices.flatMap((device) => device.periods),
    range
  )
}
