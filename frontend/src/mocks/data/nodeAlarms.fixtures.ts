/**
 * Node alarm history for the mock API, same shape as GET /nodes/:name/alarms (F-43, F-74).
 * Built from the node detail fixture and placed relative to the end of the requested range, so every
 * window shows data. F-74 example: in the last 7 days the first fuse opens twice and its Falcon is
 * silent 18 h (12 h + 6 h); a 4 h silence that started before the range is clipped by the client (F-43).
 */
import type { NodeDetailResponseDto } from '@/features/dashboard/api/nodeDetail.dto'
import type {
  NodeAlarmDto,
  NodeAlarmsResponseDto,
  NodeDeviceInactivityDto,
} from '@/features/dashboard/api/nodeAlarms.dto'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/** [days before `to`, duration in minutes or null while open, type, classification]. */
const ALARMS: Array<[number, number | null, NodeAlarmDto['type'], NodeAlarmDto['classification']]> =
  [
    [0.1, null, 'FUSE_OPENING', 'BIPHASIC'],
    [3, 8, 'FUSE_OPENING', 'MONOPHASIC'],
    [8, 86, 'FUSE_OPENING', 'TRIPHASIC'],
    // Device alarms (F-74): a device problem, not a network one.
    [10, 95, 'FREE_FALL', null],
    [12, 41, 'NO_VOLTAGE', null],
    [14, 52, 'PHASE_LOSS', null],
    [16, 4, 'FUSE_OPENING', 'MONOPHASIC'],
    [20, 300, 'LOW_ENERGY', null],
    [25, 35, 'FUSE_OPENING', 'BIPHASIC'],
  ]

export function nodeAlarmsFixture(
  detail: NodeDetailResponseDto,
  range: { from: Date; to: Date }
): NodeAlarmsResponseDto {
  const to = range.to.getTime()
  const at = (msBeforeTo: number) => new Date(to - msBeforeTo)
  const fuses = detail.fuse_sets.flatMap((set) => set.fuses)
  const firstFuse = fuses[0]
  const transformer = detail.transformers[0]

  const alarms: NodeAlarmDto[] = firstFuse
    ? ALARMS.flatMap(([daysAgo, minutes, type, classification], index): NodeAlarmDto[] => {
        // A SMAC alarm needs a transformer: on a node without one it does not exist.
        const isSmac = type === 'PHASE_LOSS'
        if (isSmac && !transformer) return []
        const start = at(daysAgo * DAY_MS)
        const end = minutes === null ? null : new Date(start.getTime() + minutes * 60_000)
        const duration = minutes ?? Math.round((to - start.getTime()) / 60_000)
        return [
          {
            id: `${detail.node}-alarm-${index}`,
            type,
            classification,
            source_id: isSmac ? transformer.id : firstFuse.id,
            channel: isSmac ? 'A' : null,
            start: start.toISOString(),
            end: end?.toISOString() ?? null,
            duration_minutes: duration,
          },
        ]
        // As the backend: every alarm active at some moment of the range, not only the ones starting in it.
      }).filter((alarm) => alarm.end === null || new Date(alarm.end) > range.from)
    : []

  const devices: NodeDeviceInactivityDto[] = []
  if (firstFuse?.hw_id) {
    devices.push({
      hw_id: firstFuse.hw_id,
      source_id: firstFuse.id,
      kind: 'FALCON',
      periods: [
        { start: at(2 * DAY_MS).toISOString(), end: at(2 * DAY_MS - 12 * HOUR_MS).toISOString() },
        { start: at(5 * DAY_MS).toISOString(), end: at(5 * DAY_MS - 6 * HOUR_MS).toISOString() },
        // Straddles the start of the 7-day window: only 2 h of it fall inside.
        {
          start: at(7 * DAY_MS + 2 * HOUR_MS).toISOString(),
          end: at(7 * DAY_MS - 2 * HOUR_MS).toISOString(),
        },
      ],
    })
  }
  if (transformer?.hw_id) {
    devices.push({
      hw_id: transformer.hw_id,
      source_id: transformer.id,
      kind: 'SMAC',
      // Overlaps the first Falcon silence: both devices quiet at once looks like a network problem.
      periods: [
        {
          start: at(2 * DAY_MS - 2 * HOUR_MS).toISOString(),
          end: at(2 * DAY_MS - 5 * HOUR_MS).toISOString(),
        },
      ],
    })
  }

  return {
    node: detail.node,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    alarms,
    // As the backend: every device of the node, each with only the silences that touch the range.
    devices: devices.map((device) => ({
      ...device,
      periods: device.periods.filter((p) => new Date(p.end ?? to) > range.from),
    })),
  }
}
