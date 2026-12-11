/** useTransformerIndicatorsQuery — load and imbalance peaks of the transformers of a range and scope element (F-71). */
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { fetchTransformerIndicators } from '../api/transformers.api'
import type { DateRange, ScopeFilter } from '../model/history.types'
import type { TransformerIndicators } from '../model/transformers.types'

export const TRANSFORMER_INDICATORS_QUERY_KEY = ['history', 'transformers'] as const

/** Disabled while the range is invalid, like the history query. The minimum-duration filter does not apply. */
export function useTransformerIndicatorsQuery(
  range: DateRange | null,
  scope: ScopeFilter
): UseQueryResult<TransformerIndicators> {
  return useQuery({
    queryKey: [...TRANSFORMER_INDICATORS_QUERY_KEY, range, scope],
    // Safe: the query only runs when `enabled`, i.e. when range is not null.
    queryFn: ({ signal }) => fetchTransformerIndicators(range as DateRange, scope, signal),
    enabled: range !== null,
    placeholderData: keepPreviousData,
  })
}
