/** Domain types of the node view telemetry history (F-28, F-72, F-75). */
import type { FuseState } from './nodeDetail.types'

/** One Falcon record. `deviceId` is the Falcon that sent it: it changes when the device is replaced. */
export interface TelemetryPoint {
  at: Date
  deviceId: string
  state: FuseState
  /** null = not reported. */
  hasVoltage: boolean | null
  /** °C. */
  temperature: number | null
  /** Supercapacitor level, %. */
  supercapsPercent: number | null
  solarPanel: number | null
  /** Inclination angle, degrees. */
  inclination: number | null
}

/** History of one fuse position: continuous even when its Falcon was replaced (F-72). */
export interface FuseSeries {
  id: string
  phase: string
  /** Oldest first. */
  points: TelemetryPoint[]
}

export interface FuseSetSeries {
  id: number
  /** Branch letter; null on a node with a single set. */
  branch: string | null
  fuses: FuseSeries[]
}

/**
 * One SMAC point: the vc, pw and pf records the backend joined within the alignment tolerance
 * (F-73, NF-12). `deviceId` is the SMAC that sent it: it changes when the device is replaced.
 * Voltages in V, currents in A, powers in W / VAr / VA, percentages in %; null = not reported.
 */
export interface SmacPoint {
  at: Date
  deviceId: string
  voltageA: number | null
  voltageB: number | null
  voltageC: number | null
  currentA: number | null
  currentB: number | null
  currentC: number | null
  currentNeutral: number | null
  activePowerA: number | null
  activePowerB: number | null
  activePowerC: number | null
  reactivePowerA: number | null
  reactivePowerB: number | null
  reactivePowerC: number | null
  apparentPowerA: number | null
  apparentPowerB: number | null
  apparentPowerC: number | null
  powerFactorA: number | null
  powerFactorB: number | null
  powerFactorC: number | null
  loadPercent: number | null
  currentUnbalancePercent: number | null
  voltageUnbalancePercent: number | null
}

/** History of one transformer: continuous even when its SMAC was replaced (F-75). */
export interface TransformerSeries {
  /** trafos.custom_id. */
  id: string
  /** Oldest first. */
  points: SmacPoint[]
}

export interface NodeTelemetry {
  nodeId: string
  from: Date
  to: Date
  fuseSets: FuseSetSeries[]
  /** Empty when the node has no transformer. */
  transformers: TransformerSeries[]
}

/** A device swapped for another one on the same fuse or transformer (same custom_id). */
export interface DeviceReplacement {
  /** custom_id of the fuse or transformer. */
  elementId: string
  at: Date
  previousDeviceId: string
  newDeviceId: string
}

export const TIME_WINDOWS = ['24h', '7d', '30d'] as const
export type TimeWindow = (typeof TIME_WINDOWS)[number]
export const DEFAULT_TIME_WINDOW: TimeWindow = '7d'

/** The Falcon variables that get their own chart (F-72). Fuse state and voltage are split by fuse set. */
export type FalconMetric =
  'state' | 'voltage' | 'temperature' | 'supercaps' | 'solar' | 'inclination'

/** The SMAC charts of F-72, each with several lines (phases, power kinds, load and unbalance). */
export type SmacMetric = 'voltage' | 'current' | 'power' | 'powerFactor' | 'load'
