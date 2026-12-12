/** Maps GET /nodes/:name/alarms to the domain (F-43, F-74). */
import type { NodeAlarmHistory } from '../model/nodeAlarms.types'
import type { NodeAlarmsResponseDto } from './nodeAlarms.dto'

const toDate = (iso: string) => new Date(iso)
const toOptionalDate = (iso: string | null) => (iso === null ? null : new Date(iso))

export function toNodeAlarmHistory(dto: NodeAlarmsResponseDto): NodeAlarmHistory {
  return {
    nodeId: dto.node,
    from: toDate(dto.from),
    to: toDate(dto.to),
    alarms: dto.alarms.map((alarm) => ({
      id: alarm.id,
      type: alarm.type,
      classification: alarm.classification,
      sourceId: alarm.source_id,
      channel: alarm.channel,
      start: toDate(alarm.start),
      end: toOptionalDate(alarm.end),
      durationMinutes: alarm.duration_minutes,
    })),
    devices: dto.devices.map((device) => ({
      deviceId: device.hw_id,
      sourceId: device.source_id,
      kind: device.kind,
      periods: device.periods.map((period) => ({
        start: toDate(period.start),
        end: toOptionalDate(period.end),
      })),
    })),
  }
}
