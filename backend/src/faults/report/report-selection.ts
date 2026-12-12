import { BadRequestException } from '@nestjs/common';
import type {
  HistoryFilterType,
  HistorySelection,
} from '../../history/history-params';
import type { FaultIndicatorsQuery } from '../fault-indicators.service';

/**
 * SCRUM-327 · F-78: the scope filter of a history report. The indicators query parameters
 * (zone_id, substation_id, circuit_id, node_id) map to a HistorySelection so the report reuses
 * HistoryService.resolveArea: its 404 rules (unknown and unauthorized elements alike) and its
 * device-level restriction. At most one filter: the frontend sends only the deepest one, and two
 * filters would make union and intersection ambiguous.
 */

export const SINGLE_FILTER_MESSAGE =
  'Select at most one of zone_id, substation_id, circuit_id, node_id';

export interface ReportFilter {
  type: HistoryFilterType;
  /** The numeric id as text for zone, substation and circuit; the node name for node. */
  id: string;
}

export interface ReportSelection {
  /** null: the whole scope of the user. */
  filter: ReportFilter | null;
  selection: HistorySelection;
}

export function reportSelection(
  query: Pick<
    FaultIndicatorsQuery,
    'zoneId' | 'substationId' | 'circuitId' | 'nodeId'
  >,
): ReportSelection {
  const filters: ReportFilter[] = [];
  if (query.zoneId !== undefined) {
    filters.push({ type: 'zone', id: String(query.zoneId) });
  }
  if (query.substationId !== undefined) {
    filters.push({ type: 'substation', id: String(query.substationId) });
  }
  if (query.circuitId !== undefined) {
    filters.push({ type: 'circuit', id: String(query.circuitId) });
  }
  if (query.nodeId !== undefined) {
    filters.push({ type: 'node', id: query.nodeId });
  }

  if (filters.length > 1) throw new BadRequestException(SINGLE_FILTER_MESSAGE);

  return {
    filter: filters[0] ?? null,
    selection: {
      zoneIds: query.zoneId === undefined ? [] : [query.zoneId],
      substationIds:
        query.substationId === undefined ? [] : [query.substationId],
      circuitIds: query.circuitId === undefined ? [] : [query.circuitId],
      nodes: query.nodeId === undefined ? [] : [query.nodeId],
    },
  };
}

/**
 * Display name of a filter. Only run after HistoryService.resolveArea accepted the selection, so an
 * unknown or unauthorized element is answered with 404 before its name is ever read.
 * $1 the filter type, $2 its id as text.
 */
export const REPORT_FILTER_NAME_SQL = `
  SELECT CASE $1::text
           WHEN 'zone' THEN (SELECT z.name FROM public.zones z WHERE z.id::text = $2::text)
           WHEN 'substation' THEN (SELECT s.name FROM public.substations s WHERE s.id::text = $2::text)
           WHEN 'circuit' THEN (SELECT c.name FROM public.circuits c WHERE c.id::text = $2::text)
           WHEN 'node' THEN (SELECT n.name FROM public.nodes n WHERE n.name = $2::text)
         END AS name
`;

export interface ReportFilterNameRow {
  name: string | null;
}
