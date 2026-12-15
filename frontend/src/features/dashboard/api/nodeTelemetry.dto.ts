/**
 * Raw shape of GET /nodes/:name/telemetry?from&to (F-72, F-73, F-75).
 * Same contract as backend/src/nodes/dto/node-telemetry.dto.ts: elements are read by their stable
 * custom_id, so a series keeps going when the physical device (hw_id) is replaced.
 */

/** One Falcon record; every measurement is null when the device did not report it. */
export interface FalconReadingDto {
  /** ISO date-time. */
  recorded_at: string
  /** Falcon that sent the record; changes when the device of the fuse is replaced. */
  hw_id: string
  /** As stored by the Falcon: 'Abierto' / 'Cerrado'. */
  fuse_state: string | null
  is_voltage_present: boolean | null
  internal_temperature: number | null
  supercaps_per: number | null
  solar_panel: number | null
  angle_incl: number | null
}

export interface FuseTelemetryDto {
  /** Fuse identifier (fuses.custom_id): the series follows the fuse, not the device. */
  id: string
  phase: string
  /** Oldest first. */
  readings: FalconReadingDto[]
}

export interface FuseSetTelemetryDto {
  id: number
  /** Branch letter; null on a node with a single set. */
  set_id: string | null
  fuses: FuseTelemetryDto[]
}

/** Raw record of smac_vc_values. */
export interface SmacVcReadingDto {
  recorded_at: string
  hw_id: string
  internal_temperature: number | null
  battery_per: number | null
  va: number | null
  vb: number | null
  vc: number | null
  ia: number | null
  ib: number | null
  ic: number | null
  in_: number | null
  cuf_percent: number | null
  vuf_percent: number | null
  load_percent: number | null
}

/** Raw record of smac_pw_values. */
export interface SmacPwReadingDto {
  recorded_at: string
  hw_id: string
  phase_a_active_power: number | null
  phase_b_active_power: number | null
  phase_c_active_power: number | null
  phase_a_reactive_power: number | null
  phase_b_reactive_power: number | null
  phase_c_reactive_power: number | null
  phase_a_apparent_power: number | null
  phase_b_apparent_power: number | null
}

/** Raw record of smac_pf_values (phase C apparent power is stored in this table). */
export interface SmacPfReadingDto {
  recorded_at: string
  hw_id: string
  phase_c_apparent_power: number | null
  phase_a_power_factor: number | null
  phase_b_power_factor: number | null
  phase_c_power_factor: number | null
}

/** vc, pw and pf records joined by the backend within the configured tolerance (F-73, NF-12). */
export type SmacAlignedReadingDto = SmacVcReadingDto &
  Omit<SmacPwReadingDto, 'recorded_at' | 'hw_id'> &
  Omit<SmacPfReadingDto, 'recorded_at' | 'hw_id'>

export interface TransformerTelemetryDto {
  /** Transformer identifier (trafos.custom_id). */
  id: string
  /** Raw tables, as stored. The frontend charts `aligned`. */
  vc: SmacVcReadingDto[]
  pw: SmacPwReadingDto[]
  pf: SmacPfReadingDto[]
  /** Oldest first. */
  aligned: SmacAlignedReadingDto[]
}

export interface NodeTelemetryResponseDto {
  node: string
  from: string
  /** Exclusive. */
  to: string
  /** Unit of each numeric measurement; null = dimensionless. */
  units: {
    falcon: Record<string, string | null>
    smac: Record<string, string | null>
  }
  /** Only the fuses the user may see. */
  fuse_sets: FuseSetTelemetryDto[]
  /** Only the transformers the user may see; empty when the node has none. */
  transformers: TransformerTelemetryDto[]
}
