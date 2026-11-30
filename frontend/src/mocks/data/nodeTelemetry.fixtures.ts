/**
 * Node telemetry for the mock API, same shape as GET /nodes/:name/telemetry (backend NodeTelemetryResponseDto).
 * The series are built from the node detail fixture, so every fuse of the detail has a history.
 * Fuse ND04821A07-A-R changes Falcon half way (FAL-00331 → FAL-00409): its line stays continuous (F-72).
 */
import type {
  FalconReadingDto,
  FuseTelemetryDto,
  NodeTelemetryResponseDto,
} from '@/features/dashboard/api/nodeTelemetry.dto'
import type { NodeDetailResponseDto } from '@/features/dashboard/api/nodeDetail.dto'

const STEP_MS = 3_600_000 * 2
/** Same values as FALCON_TELEMETRY_UNITS in the backend. */
const FALCON_UNITS = {
  internal_temperature: '°C',
  supercaps_per: '%',
  solar_panel: 'V',
  angle_incl: '°',
}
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

export function nodeTelemetryFixture(
  detail: NodeDetailResponseDto,
  range: { from: Date; to: Date }
): NodeTelemetryResponseDto {
  const window = { from: range.from.getTime(), to: range.to.getTime() }
  return {
    node: detail.node,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    units: { falcon: FALCON_UNITS, smac: {} },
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
    transformers: [],
  }
}
