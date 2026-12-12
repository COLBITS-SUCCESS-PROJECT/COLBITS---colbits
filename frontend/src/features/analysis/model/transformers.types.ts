/** Domain types of the transformer indicators of the historical view (US22 · F-71). */

/** Bands of Figma's load distribution card, from the lowest peak load to the highest. */
export type LoadBand = 'OPTIMAL' | 'HIGH' | 'OVERLOAD'

/** Overload and imbalance thresholds in force on the server (NF-22). */
export interface TransformerThresholds {
  overloadPercent: number
  voltageUnbalancePercent: number
  /** `null` while the team has not agreed a value (TD-10): no current imbalance is ever above it. */
  currentUnbalancePercent: number | null
}

/** Highest value of each SMAC percentage of one transformer in the period, as stored (TD-08). */
export interface TransformerPeaks {
  /** Stable transformer identifier (custom_id, F-75). */
  id: string
  /** At least one load or imbalance reading in the period. */
  hasData: boolean
  /** `null` when the period has no reading of that value. */
  loadPercent: number | null
  voltageUnbalancePercent: number | null
  currentUnbalancePercent: number | null
}

export interface TransformerIndicators {
  thresholds: TransformerThresholds
  /** Every transformer of the scope, most critical first; those without readings come last. */
  transformers: TransformerPeaks[]
}

/** Transformers with a load reading in each band, and the whole-number share of each band (F-71). */
export interface LoadDistribution {
  counts: Record<LoadBand, number>
  shares: Record<LoadBand, number>
  /** Transformers of the scope with no load reading in the period: they are in no band. */
  withoutLoad: number
}
