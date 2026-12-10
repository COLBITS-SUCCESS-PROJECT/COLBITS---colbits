/** Share of each phase classification in the distribution chart (F-67). */
import { PHASE_CLASSIFICATIONS } from './history.constants'
import type { PhaseClassification } from './history.types'
import { wholeShares } from './wholeShares'

/** Whole-number shares; the last non-empty class takes the rounding rest so they add up to 100. */
export function phaseShares(
  distribution: Record<PhaseClassification, number>
): Record<PhaseClassification, number> {
  return wholeShares(distribution, PHASE_CLASSIFICATIONS)
}
