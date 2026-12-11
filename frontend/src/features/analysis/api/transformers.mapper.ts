/** GET /history/transformers → domain (F-71). */
import type { TransformerIndicators } from '../model/transformers.types'
import type { TransformerIndicatorsResponseDto } from './transformers.dto'

export function toTransformerIndicators(
  dto: TransformerIndicatorsResponseDto
): TransformerIndicators {
  return {
    thresholds: {
      overloadPercent: dto.thresholds.overload_percent,
      voltageUnbalancePercent: dto.thresholds.voltage_unbalance_percent,
      currentUnbalancePercent: dto.thresholds.current_unbalance_percent,
    },
    // The backend already sorts them most critical first, so the order is kept.
    transformers: dto.transformers.map((transformer) => ({
      id: transformer.id,
      hasData: transformer.has_data,
      loadPercent: transformer.load_percent.max,
      voltageUnbalancePercent: transformer.vuf_percent.max,
      currentUnbalancePercent: transformer.cuf_percent.max,
    })),
  }
}
