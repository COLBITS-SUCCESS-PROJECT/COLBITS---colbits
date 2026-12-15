/**
 * Wire shape of GET /nodes/:name/alarms?from&to (F-43, F-74).
 * Same fields as backend/src/nodes/dto/node-alarms.dto.ts.
 */
import type { AlertType, PhaseClassification } from '../model/liveMonitoring.types'
import type { InactivityPeriodDto } from './inactiveDevices.dto'

export interface NodeAlarmDto {
  id: string
  type: AlertType
  classification: PhaseClassification | null
  source_id: string
  /** SMAC channel of a PHASE_LOSS / PHASE_OUT_OF_RANGE alarm; null otherwise. */
  channel: 'A' | 'B' | 'C' | null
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
