/** Raw shape of GET /nodes/:name/telemetry/falcon. */
// PROVISIONAL — the backend does not expose this endpoint yet (F-28, F-72); agree the contract with the backend team.

export interface FalconPointDto {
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

export interface FalconFuseSeriesDto {
  /** Fuse identifier (fuses.custom_id): the series follows the fuse, not the device. */
  id: string
  phase: string
  points: FalconPointDto[]
}

export interface FalconFuseSetSeriesDto {
  id: number
  set_id: string | null
  fuses: FalconFuseSeriesDto[]
}

export interface FalconTelemetryResponseDto {
  node: string
  from: string
  to: string
  fuse_sets: FalconFuseSetSeriesDto[]
}
