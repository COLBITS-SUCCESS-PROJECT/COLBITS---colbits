/** Transformer-indicator service call (US22 · F-71). */
import { httpClient } from '@/services/http/httpClient'
import type { DateRange, ScopeFilter } from '../model/history.types'
import type { TransformerIndicators } from '../model/transformers.types'
import { historyQueryString } from './history.api'
import type { TransformerIndicatorsResponseDto } from './transformers.dto'
import { toTransformerIndicators } from './transformers.mapper'

// Same path as backend/src/history/history.controller.ts.
export const TRANSFORMER_INDICATORS_ENDPOINT = '/history/transformers'

/**
 * Load and imbalance peaks of the transformers of the range and scope element (F-71). The endpoint takes
 * the date and scope query of GET /history and rejects any other parameter, the minimum-duration filter included.
 */
export async function fetchTransformerIndicators(
  range: DateRange,
  scope: ScopeFilter,
  signal?: AbortSignal
): Promise<TransformerIndicators> {
  const response = await httpClient<TransformerIndicatorsResponseDto>(
    `${TRANSFORMER_INDICATORS_ENDPOINT}?${historyQueryString(range, scope)}`,
    { signal }
  )
  return toTransformerIndicators(response)
}
