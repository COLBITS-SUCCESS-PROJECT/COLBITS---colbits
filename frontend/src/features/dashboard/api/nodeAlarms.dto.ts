/**
 * Wire shape of GET /nodes/:name/alarms?from&to (F-43, F-74).
 * PROVISIONAL — the backend does not expose it yet; names follow GET /device/inactive and GET /faults.
 */
import type { AlertType, PhaseClassification } from '../model/liveMonitoring.types'
import type { InactivityPeriodDto } from './inactiveDevices.dto'

export interface NodeAlarmDto {
  id: string
  type: AlertType
  classification: PhaseClassification | null
  source_id: string
  start: string
  /** null while the alarm is open. */
  end: string | null
  duration_minutes: number
}

export interface NodeDeviceInactivityDto {
  hw_id: string
  source_id: string
  kind: 'FALCON' | 'SMAC'
  /** Every silence that overlaps [from, to), not clipped: the client clips them (F-43). */
  periods: InactivityPeriodDto[]
}

export interface NodeAlarmsResponseDto {
  node: string
  from: string
  to: string
  /** Newest first. */
  alarms: NodeAlarmDto[]
  devices: NodeDeviceInactivityDto[]
}
