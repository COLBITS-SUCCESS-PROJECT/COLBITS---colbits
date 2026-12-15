/** useNodeTelemetryQuery — Falcon and SMAC history of a node over a time window (F-28, F-72). */
import { useMemo } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { fetchNodeTelemetry } from '../api/nodes.api'
import { rangeOf } from '../model/nodeTelemetry.rules'
import type { NodeTelemetry, TimeWindow } from '../model/nodeTelemetry.types'

export const nodeTelemetryQueryKey = (nodeId: string, window: TimeWindow) =>
  ['nodes', nodeId, 'telemetry', window] as const

/** The range is fixed when the window changes, not on every render, so the query does not loop. */
export function useNodeTelemetryQuery(
  nodeId: string,
  window: TimeWindow
): UseQueryResult<NodeTelemetry> {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` is read once per node and window on purpose.
  const range = useMemo(() => rangeOf(window, new Date()), [nodeId, window])
  return useQuery({
    queryKey: [...nodeTelemetryQueryKey(nodeId, window), range.to.getTime()],
    queryFn: ({ signal }) => fetchNodeTelemetry(nodeId, range, signal),
  })
}
