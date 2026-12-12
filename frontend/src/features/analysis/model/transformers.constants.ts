/** Constants of the transformer indicators (US22 · F-71). */
import type { LoadBand } from './transformers.types'

/** Order of the bands in the legend (Figma: Chart Cards → Load distribution). */
export const LOAD_BANDS: LoadBand[] = ['OPTIMAL', 'HIGH', 'OVERLOAD']

/**
 * Figma: a peak load under 50 % is optimal. The top band starts at the overload threshold that the
 * service returns (90 % by default, CL-05), not at Figma's 80 %, so the card and the overload alert agree.
 */
export const LOAD_HIGH_FROM_PERCENT = 50

/** Semantic tokens (styles/semantic.css) — SVG attributes cannot take Tailwind classes. */
export const LOAD_BAND_COLORS: Record<LoadBand, string> = {
  OPTIMAL: 'var(--color-load-optimal)',
  HIGH: 'var(--color-load-high)',
  OVERLOAD: 'var(--color-load-overload)',
}

/** Tailwind classes of the legend squares, same colors as the slices. */
export const LOAD_BAND_SWATCH: Record<LoadBand, string> = {
  OPTIMAL: 'bg-load-optimal',
  HIGH: 'bg-load-high',
  OVERLOAD: 'bg-load-overload',
}
