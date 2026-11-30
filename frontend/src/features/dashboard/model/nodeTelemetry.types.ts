/** Domain types of the node view's Falcon telemetry history (F-28, F-72). */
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

export interface FalconTelemetry {
  nodeId: string
  from: Date
  to: Date
  fuseSets: FuseSetSeries[]
}

/** A Falcon swapped for another one on the same fuse. */
export interface DeviceReplacement {
  fuseId: string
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
