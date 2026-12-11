/** Node service calls — one function per endpoint. */
import { httpClient } from '@/services/http/httpClient'
import type { NetworkNode } from '../model/liveMonitoring.types'
import type { NodeAlarmHistory } from '../model/nodeAlarms.types'
import type { NodeDetail } from '../model/nodeDetail.types'
import type { NodeTelemetry } from '../model/nodeTelemetry.types'
import type { NodeAlarmsResponseDto } from './nodeAlarms.dto'
import { toNodeAlarmHistory } from './nodeAlarms.mapper'
import type { NodeDetailResponseDto } from './nodeDetail.dto'
import { toNodeDetail } from './nodeDetail.mapper'
import type { NodeTelemetryResponseDto } from './nodeTelemetry.dto'
import { toNodeTelemetry } from './nodeTelemetry.mapper'
import type { NodesResponseDto } from './nodes.dto'
import { toNetworkNodes } from './nodes.mapper'

// PROVISIONAL — pending OpenAPI confirmation (OQ-02). Same path as backend/src/nodes/nodes.controller.ts.
export const NODES_ENDPOINT = '/nodes'

/** Nodes within the authenticated user's scope. The backend applies the scope (F-10). */
export async function fetchNodes(signal?: AbortSignal): Promise<NetworkNode[]> {
  const response = await httpClient<NodesResponseDto>(NODES_ENDPOINT, {
    signal,
    background: true,
  })
  return toNetworkNodes(response)
}

/** Detail of one node for the map panel (F-27). 404 when the node is outside the user's scope. */
export async function fetchNodeDetail(nodeId: string, signal?: AbortSignal): Promise<NodeDetail> {
  const response = await httpClient<NodeDetailResponseDto>(
    `${NODES_ENDPOINT}/${encodeURIComponent(nodeId)}/detail`,
    { signal, background: true }
  )
  return toNodeDetail(response)
}

/**
 * Telemetry history of one node over [from, to) (F-28, F-72, F-75). Elements are read by custom_id, so
 * a series stays continuous when its device was replaced. 404 outside the user's scope (F-10); the
 * backend rejects ranges longer than 31 days with a 400.
 */
export async function fetchNodeTelemetry(
  nodeId: string,
  range: { from: Date; to: Date },
  signal?: AbortSignal
): Promise<NodeTelemetry> {
  const query = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() })
  const response = await httpClient<NodeTelemetryResponseDto>(
    `${NODES_ENDPOINT}/${encodeURIComponent(nodeId)}/telemetry?${query.toString()}`,
    { signal }
  )
  return toNodeTelemetry(response)
}

/**
 * Faults, alarms and device silences of one node over [from, to) (F-43, F-74).
 * PROVISIONAL — not in the backend yet; the mock (MSW) answers it meanwhile. 404 outside the scope (F-10).
 */
export async function fetchNodeAlarms(
  nodeId: string,
  range: { from: Date; to: Date },
  signal?: AbortSignal
): Promise<NodeAlarmHistory> {
  const query = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() })
  const response = await httpClient<NodeAlarmsResponseDto>(
    `${NODES_ENDPOINT}/${encodeURIComponent(nodeId)}/alarms?${query.toString()}`,
    { signal }
  )
  return toNodeAlarmHistory(response)
}
