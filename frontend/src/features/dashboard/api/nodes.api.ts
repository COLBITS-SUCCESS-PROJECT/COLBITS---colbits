/** Node service calls — one function per endpoint. */
import { httpClient } from '@/services/http/httpClient'
import type { NetworkNode } from '../model/liveMonitoring.types'
import type { NodeDetail } from '../model/nodeDetail.types'
import type { FalconTelemetry } from '../model/nodeTelemetry.types'
import type { NodeDetailResponseDto } from './nodeDetail.dto'
import { toNodeDetail } from './nodeDetail.mapper'
import type { FalconTelemetryResponseDto } from './nodeTelemetry.dto'
import { toFalconTelemetry } from './nodeTelemetry.mapper'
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
 * Falcon telemetry history of one node over [from, to], one series per fuse (F-28, F-72). The series
 * follows the fuse position, so it stays continuous when a Falcon was replaced.
 */
// PROVISIONAL — the backend does not expose this endpoint yet; agree the contract before connecting it.
export async function fetchFalconTelemetry(
  nodeId: string,
  range: { from: Date; to: Date },
  signal?: AbortSignal
): Promise<FalconTelemetry> {
  const query = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() })
  const response = await httpClient<FalconTelemetryResponseDto>(
    `${NODES_ENDPOINT}/${encodeURIComponent(nodeId)}/telemetry/falcon?${query.toString()}`,
    { signal }
  )
  return toFalconTelemetry(response)
}
