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

/** F-43: total silence of one device inside the range (5 h + 3 h + 2 of a 4 h period = 10 h). */
export function deviceInactivityMinutes(device: NodeDeviceInactivity, range: TimeRange): number {
  const ms = device.periods.reduce((total, period) => {
    const clipped = clipPeriod(period, range)
    return clipped ? total + (clipped[1] - clipped[0]) : total
  }, 0)
  return toMinutes(ms)
}

/**
 * F-74: total accumulated inactivity of the node inside the range, from the silences of its devices.
 */
export function nodeInactivityMinutes(devices: NodeDeviceInactivity[], range: TimeRange): number {
  // TODO(human): decide how the silences of several devices add up to the node total.
  void devices
  void range
  return 0
}
