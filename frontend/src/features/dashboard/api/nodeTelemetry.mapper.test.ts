/** Unit tests for the node telemetry mapper — input is exactly what backend/src/nodes/node-telemetry.service.ts returns. */
import { describe, it, expect } from 'vitest'
import type {
  FalconReadingDto,
  NodeTelemetryResponseDto,
  SmacAlignedReadingDto,
} from './nodeTelemetry.dto'
import { toNodeTelemetry } from './nodeTelemetry.mapper'

const reading = (recordedAt: string, hwId: string, fuseState: string | null): FalconReadingDto => ({
  recorded_at: recordedAt,
  hw_id: hwId,
  fuse_state: fuseState,
  is_voltage_present: fuseState === 'Cerrado',
  internal_temperature: 31.5,
  supercaps_per: 87,
  solar_panel: 4.1,
  angle_incl: null,
})

const aligned = (recordedAt: string, hwId: string): SmacAlignedReadingDto => ({
  recorded_at: recordedAt,
  hw_id: hwId,
  internal_temperature: 35.2,
  battery_per: 92,
  va: 127.1,
  vb: 126.8,
  vc: null,
  ia: 40,
  ib: 41,
  ic: 42,
  in_: 3,
  cuf_percent: 5,
  vuf_percent: 1,
  load_percent: 60,
  phase_a_active_power: 1200,
  phase_b_active_power: 1150,
  phase_c_active_power: 1180,
  phase_a_reactive_power: 300,
  phase_b_reactive_power: 290,
  phase_c_reactive_power: 310,
  phase_a_apparent_power: 1237,
  phase_b_apparent_power: 1186,
  phase_c_apparent_power: 1220,
  phase_a_power_factor: 0.97,
  phase_b_power_factor: 0.96,
  phase_c_power_factor: 0.95,
})

const RESPONSE: NodeTelemetryResponseDto = {
  node: '0000100002',
  from: '2026-10-29T05:00:00.000Z',
  to: '2026-10-30T05:00:00.000Z',
  units: { falcon: { internal_temperature: '°C' }, smac: {} },
  fuse_sets: [
    {
      id: 2,
      set_id: 'A',
      fuses: [
        {
          id: '0000100002-A-R',
          phase: 'R',
          // Out of order on purpose; the Falcon was replaced between both records (F-75).
          readings: [
            reading('2026-10-29T16:00:00.000Z', '1301000099', 'Abierto'),
            reading('2026-10-29T15:40:00.000Z', '1301000007', 'Cerrado'),
          ],
        },
        { id: '0000100002-A-S', phase: 'S', readings: [] },
      ],
    },
  ],
  transformers: [
    {
      id: '0000100002-T1-2',
      vc: [],
      pw: [],
      pf: [],
      aligned: [
        aligned('2026-10-29T16:00:00.000Z', '0501000009'),
        aligned('2026-10-29T15:38:00.000Z', '0501000002'),
      ],
    },
  ],
}

describe('toNodeTelemetry', () => {
  it('maps the window and keeps the fuse set and fuse identity (custom_id)', () => {
    const telemetry = toNodeTelemetry(RESPONSE)

    expect(telemetry.nodeId).toBe('0000100002')
    expect(telemetry.from).toEqual(new Date('2026-10-29T05:00:00.000Z'))
    expect(telemetry.to).toEqual(new Date('2026-10-30T05:00:00.000Z'))
    expect(telemetry.fuseSets).toHaveLength(1)
    expect(telemetry.fuseSets[0].branch).toBe('A')
    expect(telemetry.fuseSets[0].fuses.map((fuse) => fuse.id)).toEqual([
      '0000100002-A-R',
      '0000100002-A-S',
    ])
    expect(telemetry.fuseSets[0].fuses[1].points).toEqual([])
  })

  it('F-75: one series per fuse, oldest first, with the device of every record', () => {
    const [first, second] = toNodeTelemetry(RESPONSE).fuseSets[0].fuses[0].points

    expect(first).toEqual({
      at: new Date('2026-10-29T15:40:00.000Z'),
      deviceId: '1301000007',
      state: 'CLOSED',
      hasVoltage: true,
      temperature: 31.5,
      supercapsPercent: 87,
      solarPanel: 4.1,
      inclination: null,
    })
    expect(second.deviceId).toBe('1301000099')
    expect(second.state).toBe('OPEN')
  })

  it('F-73, F-75: maps the aligned SMAC series of each transformer, oldest first, with its device', () => {
    const [transformer] = toNodeTelemetry(RESPONSE).transformers
    const [first, second] = transformer.points

    expect(transformer.id).toBe('0000100002-T1-2')
    expect(first.at).toEqual(new Date('2026-10-29T15:38:00.000Z'))
    expect(first.deviceId).toBe('0501000002')
    expect(second.deviceId).toBe('0501000009')
    expect(first).toMatchObject({
      voltageA: 127.1,
      voltageC: null,
      currentNeutral: 3,
      activePowerA: 1200,
      reactivePowerC: 310,
      apparentPowerC: 1220,
      powerFactorB: 0.96,
      loadPercent: 60,
      currentUnbalancePercent: 5,
      voltageUnbalancePercent: 1,
    })
  })
})
