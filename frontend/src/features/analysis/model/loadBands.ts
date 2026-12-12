/** Load band of each transformer and the share of each band (F-71 · Figma: Chart Cards → Load distribution). */
import { LOAD_BANDS, LOAD_HIGH_FROM_PERCENT } from './transformers.constants'
import type { LoadBand, LoadDistribution, TransformerPeaks } from './transformers.types'
import { wholeShares } from './wholeShares'

/** Band of a peak load. Only a load strictly above the threshold is an overload, as in the backend's alert. */
export function loadBandOf(peakLoad: number, overloadPercent: number): LoadBand {
  if (peakLoad > overloadPercent) return 'OVERLOAD'
  if (peakLoad >= LOAD_HIGH_FROM_PERCENT) return 'HIGH'
  return 'OPTIMAL'
}

/** Transformers per band by their peak load in the period; those without a load reading are counted apart. */
export function loadDistribution(
  transformers: readonly TransformerPeaks[],
  overloadPercent: number
): LoadDistribution {
  const counts: Record<LoadBand, number> = { OPTIMAL: 0, HIGH: 0, OVERLOAD: 0 }
  let withoutLoad = 0
  for (const { loadPercent } of transformers) {
    if (loadPercent === null) withoutLoad += 1
    else counts[loadBandOf(loadPercent, overloadPercent)] += 1
  }
  return { counts, shares: wholeShares(counts, LOAD_BANDS), withoutLoad }
}

/** True when a value is strictly above a configured threshold; a missing value or threshold never is. */
export function isAboveThreshold(value: number | null, threshold: number | null): boolean {
  return value !== null && threshold !== null && value > threshold
}
