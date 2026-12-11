/** useNodeAlarmsQuery — alarm history and device silences of a node over a time window (F-43, F-74). */
import { useMemo } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { fetchNodeAlarms } from '../api/nodes.api'
import type { NodeAlarmHistory } from '../model/nodeAlarms.types'
import { rangeOf } from '../model/nodeTelemetry.rules'
import type { TimeWindow } from '../model/nodeTelemetry.types'

export const nodeAlarmsQueryKey = (nodeId: string, window: TimeWindow) =>
  ['nodes', nodeId, 'alarms', window] as const

/** Same windows as the Time series tab; the range is fixed per node and window so the query does not loop. */
export function useNodeAlarmsQuery(
  nodeId: string,
  window: TimeWindow
): UseQueryResult<NodeAlarmHistory> {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` is read once per node and window on purpose.
  const range = useMemo(() => rangeOf(window, new Date()), [nodeId, window])
  return useQuery({
    queryKey: [...nodeAlarmsQueryKey(nodeId, window), range.to.getTime()],
    queryFn: ({ signal }) => fetchNodeAlarms(nodeId, range, signal),
  })
}
