/** useFalconTelemetryQuery — Falcon history of a node over a time window (F-28, F-72). */
import { useMemo } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { fetchFalconTelemetry } from '../api/nodes.api'
import { rangeOf } from '../model/nodeTelemetry.rules'
import type { FalconTelemetry, TimeWindow } from '../model/nodeTelemetry.types'

export const falconTelemetryQueryKey = (nodeId: string, window: TimeWindow) =>
  ['nodes', nodeId, 'telemetry', 'falcon', window] as const

/** The range is fixed when the window changes, not on every render, so the query does not loop. */
export function useFalconTelemetryQuery(
  nodeId: string,
  window: TimeWindow
): UseQueryResult<FalconTelemetry> {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` is read once per node and window on purpose.
  const range = useMemo(() => rangeOf(window, new Date()), [nodeId, window])
  return useQuery({
    queryKey: [...falconTelemetryQueryKey(nodeId, window), range.to.getTime()],
    queryFn: ({ signal }) => fetchFalconTelemetry(nodeId, range, signal),
  })
}
