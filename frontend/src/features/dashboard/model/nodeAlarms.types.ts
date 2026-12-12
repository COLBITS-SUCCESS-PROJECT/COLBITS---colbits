/** Domain types of the Alarm history tab of the node view (F-43, F-74). */
import type { InactivePeriod } from './inactiveDevices.types'
import type { AlertType, DeviceKind, PhaseClassification } from './liveMonitoring.types'

/** A past or open fault / alarm of the node. `end` is null while it is still open. */
export interface NodeAlarmRecord {
  id: string
  type: AlertType
  /** Only fuse openings are classified (F-48); null for every other alarm. */
  classification: PhaseClassification | null
  /** custom_id of the fuse, channel or transformer that raised it. */
  sourceId: string
  /** SMAC channel of a PHASE_LOSS / PHASE_OUT_OF_RANGE alarm; null otherwise. */
  channel: 'A' | 'B' | 'C' | null
  start: Date
  end: Date | null
  /** Activation to resolution, or to the moment of the request while open (F-63). */
  durationMinutes: number
}

/** Communication silences of one device of the node (F-38, F-39). */
export interface NodeDeviceInactivity {
  /** Hardware id (hw_id). */
  deviceId: string
  /** custom_id of the fuse (Falcon) or transformer (SMAC) it monitors. */
  sourceId: string
  kind: DeviceKind
  periods: InactivePeriod[]
}

export interface NodeAlarmHistory {
  nodeId: string
  from: Date
  to: Date
  /** Newest first. */
  alarms: NodeAlarmRecord[]
  devices: NodeDeviceInactivity[]
}

export interface TimeRange {
  from: Date
  to: Date
}
