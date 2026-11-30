/**
 * Node telemetry for the mock API, same shape as GET /nodes/:name/telemetry (backend NodeTelemetryResponseDto).
 * The series are built from the node detail fixture, so every fuse of the detail has a history.
 * Fuse ND04821A07-A-R changes Falcon half way (FAL-00331 → FAL-00409) and the transformer of
 * ND04821A07 changes SMAC half way (SMA-00117 → SMA-00218): both lines stay continuous (F-75).
 * The SMAC tables arrive 20 s apart; `aligned` joins them as the backend does (F-73).
 */
import type {
  FalconReadingDto,
  FuseTelemetryDto,
  NodeTelemetryResponseDto,
  SmacAlignedReadingDto,
  TransformerTelemetryDto,
} from '@/features/dashboard/api/nodeTelemetry.dto'
import type {
  NodeDetailResponseDto,
  TransformerDetailDto,
} from '@/features/dashboard/api/nodeDetail.dto'

const STEP_MS = 3_600_000 * 2
/** Same values as FALCON_TELEMETRY_UNITS in the backend. */
const FALCON_UNITS = {
  internal_temperature: '°C',
  supercaps_per: '%',
  solar_panel: 'V',
  angle_incl: '°',
}
/** Same values as SMAC_TELEMETRY_UNITS in the backend (the per-phase power keys are left out). */
const SMAC_UNITS = { va: 'V', ia: 'A', load_percent: '%', phase_a_power_factor: null }
/** Transformer whose SMAC is replaced half way through the window. */
const REPLACED_TRANSFORMER = 'ND04821A07-T1'
const REPLACED_SMAC = 'SMA-00117'
/** Time between the vc, pw and pf uplinks of one SMAC reading. */
const SMAC_TABLE_OFFSET_MS = 20_000
/** Fuse whose Falcon is replaced half way through the window. */
const REPLACED_FUSE = 'ND04821A07-A-R'
const REPLACED_DEVICE = 'FAL-00331'
/** Fuse of the F-72 example that opens: its set shows an open fuse and no voltage at the end. */
const OPENING_FUSE = 'ND04821A07-B-R'

function point(
  at: number,
  index: number,
  total: number,
  deviceId: string,
  opens: boolean
): FalconReadingDto {
  const isOpen = opens && index >= total - 4
  const wave = Math.sin(index / 3)
  return {
    recorded_at: new Date(at).toISOString(),
    hw_id: deviceId,
    fuse_state: isOpen ? 'Abierto' : 'Cerrado',
    is_voltage_present: !isOpen,
    internal_temperature: Math.round((28 + wave * 6) * 10) / 10,
    supercaps_per: Math.round(86 + wave * 3),
    solar_panel: Math.max(0, Math.round((5 + wave * 2) * 10) / 10),
    angle_incl: Math.round((2 + wave) * 10) / 10,
  }
}

function seriesOf(
  fuseId: string,
  phase: string,
  deviceId: string,
  range: { from: number; to: number }
): FuseTelemetryDto {
  const total = Math.max(1, Math.floor((range.to - range.from) / STEP_MS))
  const readings = Array.from({ length: total + 1 }, (_, index) => {
    const at = range.from + index * STEP_MS
    const device = fuseId === REPLACED_FUSE && index < total / 2 ? REPLACED_DEVICE : deviceId
    return point(at, index, total + 1, device, fuseId === OPENING_FUSE)
  })
  return { id: fuseId, phase, readings }
}

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits

function smacReading(at: number, index: number, deviceId: string): SmacAlignedReadingDto {
  const wave = Math.sin(index / 4)
  const current = (phase: number) => round(40 + wave * 12 + phase * 3)
  const active = (phase: number) => round(4200 + wave * 900 + phase * 150, 0)
  const reactive = (phase: number) => round(1100 + wave * 200 + phase * 40, 0)
  const apparent = (phase: number) => round(Math.hypot(active(phase), reactive(phase)), 0)
  return {
    recorded_at: new Date(at).toISOString(),
    hw_id: deviceId,
    internal_temperature: round(34 + wave * 4),
    battery_per: 64,
    va: round(127 + wave * 1.5),
    vb: round(126.5 + wave * 1.2),
    vc: round(127.4 + wave),
    ia: current(0),
    ib: current(1),
    ic: current(2),
    in_: round(4 + wave * 2),
    cuf_percent: round(6 + wave * 2),
    vuf_percent: round(1 + wave * 0.4),
    load_percent: round(58 + wave * 15),
    phase_a_active_power: active(0),
    phase_b_active_power: active(1),
    phase_c_active_power: active(2),
    phase_a_reactive_power: reactive(0),
    phase_b_reactive_power: reactive(1),
    phase_c_reactive_power: reactive(2),
    phase_a_apparent_power: apparent(0),
    phase_b_apparent_power: apparent(1),
    phase_c_apparent_power: apparent(2),
    phase_a_power_factor: round(active(0) / apparent(0), 2),
    phase_b_power_factor: round(active(1) / apparent(1), 2),
    phase_c_power_factor: round(active(2) / apparent(2), 2),
  }
}

function transformerSeriesOf(
  transformer: TransformerDetailDto,
  range: { from: number; to: number }
): TransformerTelemetryDto {
  // A SMAC that never reported has no history.
  if (transformer.recorded_at === null) {
    return { id: transformer.id, vc: [], pw: [], pf: [], aligned: [] }
  }
  const total = Math.max(1, Math.floor((range.to - range.from) / STEP_MS))
  const aligned = Array.from({ length: total }, (_, index) => {
    const device =
      transformer.id === REPLACED_TRANSFORMER && index < total / 2
        ? REPLACED_SMAC
        : (transformer.hw_id ?? 'SMA-00000')
    return smacReading(range.from + index * STEP_MS, index, device)
  })
  // The raw tables, as stored: pw and pf arrive a few seconds after vc (CL-22).
  const shifted = (reading: SmacAlignedReadingDto, tables: number) =>
    new Date(Date.parse(reading.recorded_at) + tables * SMAC_TABLE_OFFSET_MS).toISOString()
  return {
    id: transformer.id,
    vc: aligned.map((r) => ({
      recorded_at: r.recorded_at,
      hw_id: r.hw_id,
      internal_temperature: r.internal_temperature,
      battery_per: r.battery_per,
      va: r.va,
      vb: r.vb,
      vc: r.vc,
      ia: r.ia,
      ib: r.ib,
      ic: r.ic,
      in_: r.in_,
      cuf_percent: r.cuf_percent,
      vuf_percent: r.vuf_percent,
      load_percent: r.load_percent,
    })),
    pw: aligned.map((r) => ({
      recorded_at: shifted(r, 1),
      hw_id: r.hw_id,
      phase_a_active_power: r.phase_a_active_power,
      phase_b_active_power: r.phase_b_active_power,
      phase_c_active_power: r.phase_c_active_power,
      phase_a_reactive_power: r.phase_a_reactive_power,
      phase_b_reactive_power: r.phase_b_reactive_power,
      phase_c_reactive_power: r.phase_c_reactive_power,
      phase_a_apparent_power: r.phase_a_apparent_power,
      phase_b_apparent_power: r.phase_b_apparent_power,
    })),
    pf: aligned.map((r) => ({
      recorded_at: shifted(r, 2),
      hw_id: r.hw_id,
      phase_c_apparent_power: r.phase_c_apparent_power,
      phase_a_power_factor: r.phase_a_power_factor,
      phase_b_power_factor: r.phase_b_power_factor,
      phase_c_power_factor: r.phase_c_power_factor,
    })),
    aligned,
  }
}

export function nodeTelemetryFixture(
  detail: NodeDetailResponseDto,
  range: { from: Date; to: Date }
): NodeTelemetryResponseDto {
  const window = { from: range.from.getTime(), to: range.to.getTime() }
  return {
    node: detail.node,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    units: { falcon: FALCON_UNITS, smac: SMAC_UNITS },
    fuse_sets: detail.fuse_sets.map((set) => ({
      id: set.id,
      set_id: set.set_id,
      // A Falcon that never reported has no history.
      fuses: set.fuses.map((fuse) =>
        fuse.recorded_at === null
          ? { id: fuse.id, phase: fuse.phase, readings: [] }
          : seriesOf(fuse.id, fuse.phase, fuse.hw_id ?? 'FAL-00000', window)
      ),
    })),
    transformers: detail.transformers.map((transformer) =>
      transformerSeriesOf(transformer, window)
    ),
  }
}
