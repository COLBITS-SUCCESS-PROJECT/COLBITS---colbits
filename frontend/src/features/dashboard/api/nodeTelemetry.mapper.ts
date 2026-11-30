/** Node telemetry DTO → domain model. The only place that knows the backend field names of the history. */
import type { NodeTelemetry, TelemetryPoint } from '../model/nodeTelemetry.types'
import type { FalconReadingDto, NodeTelemetryResponseDto } from './nodeTelemetry.dto'
import { toFuseState } from './nodeDetail.mapper'

function toPoint(dto: FalconReadingDto): TelemetryPoint {
  return {
    at: new Date(dto.recorded_at),
    deviceId: dto.hw_id,
    state: toFuseState(dto.fuse_state),
    hasVoltage: dto.is_voltage_present,
    temperature: dto.internal_temperature,
    supercapsPercent: dto.supercaps_per,
    solarPanel: dto.solar_panel,
    inclination: dto.angle_incl,
  }
}

export function toNodeTelemetry(dto: NodeTelemetryResponseDto): NodeTelemetry {
  return {
    nodeId: dto.node,
    from: new Date(dto.from),
    to: new Date(dto.to),
    fuseSets: dto.fuse_sets.map((set) => ({
      id: set.id,
      branch: set.set_id,
      fuses: set.fuses.map((fuse) => ({
        id: fuse.id,
        phase: fuse.phase,
        // Oldest first, whatever order the API sends.
        points: fuse.readings.map(toPoint).sort((a, b) => a.at.getTime() - b.at.getTime()),
      })),
    })),
  }
}
