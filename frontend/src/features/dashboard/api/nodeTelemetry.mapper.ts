/** Node telemetry DTO → domain model. The only place that knows the backend field names of the history. */
import type { NodeTelemetry, SmacPoint, TelemetryPoint } from '../model/nodeTelemetry.types'
import type {
  FalconReadingDto,
  NodeTelemetryResponseDto,
  SmacAlignedReadingDto,
} from './nodeTelemetry.dto'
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

/** The aligned series is what the charts draw: vc, pw and pf already joined by the backend (F-73). */
function toSmacPoint(dto: SmacAlignedReadingDto): SmacPoint {
  return {
    at: new Date(dto.recorded_at),
    deviceId: dto.hw_id,
    voltageA: dto.va,
    voltageB: dto.vb,
    voltageC: dto.vc,
    currentA: dto.ia,
    currentB: dto.ib,
    currentC: dto.ic,
    currentNeutral: dto.in_,
    activePowerA: dto.phase_a_active_power,
    activePowerB: dto.phase_b_active_power,
    activePowerC: dto.phase_c_active_power,
    reactivePowerA: dto.phase_a_reactive_power,
    reactivePowerB: dto.phase_b_reactive_power,
    reactivePowerC: dto.phase_c_reactive_power,
    apparentPowerA: dto.phase_a_apparent_power,
    apparentPowerB: dto.phase_b_apparent_power,
    apparentPowerC: dto.phase_c_apparent_power,
    powerFactorA: dto.phase_a_power_factor,
    powerFactorB: dto.phase_b_power_factor,
    powerFactorC: dto.phase_c_power_factor,
    loadPercent: dto.load_percent,
    currentUnbalancePercent: dto.cuf_percent,
    voltageUnbalancePercent: dto.vuf_percent,
  }
}

const byTime = (a: { at: Date }, b: { at: Date }) => a.at.getTime() - b.at.getTime()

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
        points: fuse.readings.map(toPoint).sort(byTime),
      })),
    })),
    transformers: dto.transformers.map((transformer) => ({
      id: transformer.id,
      points: transformer.aligned.map(toSmacPoint).sort(byTime),
    })),
  }
}
