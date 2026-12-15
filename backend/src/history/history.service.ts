import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { classifyFault } from '../faults/fault-classification';
import {
  type FuseEvent,
  type FuseFault,
  groupFuseFaults,
} from '../faults/fault-grouping';
import {
  faultDurationSeconds,
  filterByMinimumDuration,
  openFaultReferenceEnd,
  resolveMinimumDurationFilter,
} from '../faults/fault-duration-filter';
import { FaultsService } from '../faults/faults.service';
import { Node } from '../nodes/node.entity';
import { applyNodeScope } from '../scope/scope-query.helper';
import { ScopeContext } from '../scope/scope.types';
import {
  HistoryFilterDto,
  HistoryPhaseDistributionDto,
  HistoryResponseDto,
} from './dto/history.dto';
import { TransformerHistoryIndicatorsResponseDto } from './dto/transformer-indicators.dto';
import {
  HISTORY_TIMEZONE,
  bucketsBetween,
  buildSeries,
} from './history-buckets';
import {
  HistoryQuery,
  HistorySelection,
  isEmptySelection,
  selectionSize,
} from './history-params';
import {
  FUSE_OPENING_PATTERN,
  HISTORY_FUSE_EVENTS_SQL,
  HISTORY_NO_VOLTAGE_STARTS_SQL,
  NO_VOLTAGE_PATTERN,
  type HistoryFuseEventRow,
  type HistoryNoVoltageStartRow,
} from './history-queries';
import {
  DEVICE_SCOPED_FUSES_SQL,
  DEVICE_SCOPED_TRANSFORMERS_SQL,
  type DeviceScopedFusesRow,
  type DeviceScopedTransformersRow,
  SELECTION_OVERLAP_SQL,
  SelectionOverlapRow,
} from './history-selection';
import {
  HISTORY_SCOPED_TRANSFORMERS_SQL,
  HISTORY_SMAC_VC_SQL,
  type HistoryScopedTransformerRow,
  type HistorySmacVcRow,
  buildTransformerIndicators,
} from './transformer-indicators';

const SELECTION_NOT_FOUND = 'Selected scope element not found';
const MINUTE_MS = 60_000;

/**
 * What a historical read may see, as resolveArea returns it for a user and a selection: the nodes
 * (selection union intersected with the node scope) and, when the user has device-level
 * assignments, the only fuses (fuses.custom_id) whose events may be read. Always build it with
 * resolveArea: a hand-made area with `fuses: null` reads every fuse of its nodes.
 */
export interface HistoryArea {
  nodes: readonly string[];
  /** null: every fuse of `nodes`; otherwise only these fuses (possibly none). */
  fuses: readonly string[] | null;
}

/**
 * Authorized nodes and transformers (trafos.custom_id) for historical SMAC reads (SCRUM-323 · F-71).
 * `transformers: null` means every transformer of `nodes`; an empty array fails closed.
 */
export interface TransformerHistoryArea {
  nodes: readonly string[];
  /** null: every transformer of `nodes`; otherwise only these transformers (possibly none). */
  transformers: readonly string[] | null;
}

/** The range of a historical fault read: starts in [from, to), episodes complete as of asOf. */
export interface HistoryFaultRange {
  from: Date;
  to: Date;
  /** Instant the faults are complete at (their later openings, closes and state); usually now. */
  asOf: Date;
}

/**
 * SCRUM-283 · US20 (F-64, F-65, F-66), SCRUM-284 (F-67) & SCRUM-323 (F-71): historical series of
 * fuse faults, phase distribution, loss-of-voltage alarms, and transformer load/imbalance indicators.
 */
@Injectable()
export class HistoryService {
  constructor(
    @InjectRepository(Node)
    private readonly nodesRepository: Repository<Node>,
    private readonly faultsService: FaultsService,
  ) {}

  async history(
    scope: ScopeContext,
    query: HistoryQuery,
    now: Date = new Date(),
  ): Promise<HistoryResponseDto> {
    const area = await this.resolveArea(scope, query.selection);
    const buckets = bucketsBetween(query.from, query.to, query.interval);
    const minimumDurationFilter = resolveMinimumDurationFilter(
      {
        minDurationFilter: query.minDurationFilter ?? false,
        minDurationMinutes: query.minDurationMinutes,
      },
      this.faultsService.getMinDurationMinutes(),
    );
    const { fuseFaults, voltageAlarmStarts } = await this.startsIn(
      area,
      query,
      now,
    );
    const openReferenceEnd = openFaultReferenceEnd(query.to, now);
    const includedFaults = filterByMinimumDuration(
      fuseFaults,
      minimumDurationFilter,
      (fault) => faultDurationSeconds(fault, openReferenceEnd),
    );
    const series = buildSeries(
      buckets,
      query.from,
      query.to,
      includedFaults.map((fault) => fault.startedAt),
      voltageAlarmStarts,
    );

    return {
      generated_at: now.toISOString(),
      from: query.from.toISOString(),
      to: query.to.toISOString(),
      timezone: HISTORY_TIMEZONE,
      interval: query.interval,
      filters: toFilterDtos(query.selection),
      fuse_grouping_window_minutes:
        this.faultsService.getGroupingWindowMinutes(),
      minimum_duration_filter: minimumDurationFilter,
      totals: {
        fuse_faults: series.totals.fuseFaults,
        voltage_alarms: series.totals.voltageAlarms,
      },
      phase_distribution: countPhaseDistribution(includedFaults),
      series: series.buckets.map((item) => ({
        start: item.bucket.start.toISOString(),
        end: item.bucket.end.toISOString(),
        is_partial: item.bucket.isPartial,
        fuse_faults: item.fuseFaults,
        voltage_alarms: item.voltageAlarms,
      })),
    };
  }

  /**
   * SCRUM-323 · F-71: Scoped period indicators from SMAC load_percent, vuf_percent, and
   * cuf_percent records, reusing HistoryService scope/bucket resolution and FaultsService
   * overload/imbalance thresholds.
   */
  async transformerIndicators(
    scope: ScopeContext,
    query: HistoryQuery,
    now: Date = new Date(),
  ): Promise<TransformerHistoryIndicatorsResponseDto> {
    const area = await this.resolveTransformerArea(scope, query.selection);
    const buckets = bucketsBetween(query.from, query.to, query.interval);
    const { thresholds } = this.faultsService.getDeviceAlertThresholds();

    let transformers: HistoryScopedTransformerRow[] = [];
    let readings: HistorySmacVcRow[] = [];

    if (!isEmptyTransformerArea(area)) {
      transformers = await this.nodesRepository.query(
        HISTORY_SCOPED_TRANSFORMERS_SQL,
        [[...area.nodes], transformersParameter(area)],
      );

      if (transformers.length > 0) {
        const transformerIds = transformers.map((row) => row.transformer_id);
        const prefixes = [
          ...new Set(transformerIds.map((id) => id.slice(0, 10))),
        ];
        readings = await this.nodesRepository.query(HISTORY_SMAC_VC_SQL, [
          prefixes,
          transformerIds,
          query.from.toISOString(),
          query.to.toISOString(),
        ]);
      }
    }

    const aggregated = buildTransformerIndicators({
      buckets,
      from: query.from,
      to: query.to,
      transformers,
      readings,
      thresholds,
    });

    return {
      generated_at: now.toISOString(),
      from: query.from.toISOString(),
      to: query.to.toISOString(),
      timezone: HISTORY_TIMEZONE,
      interval: query.interval,
      filters: toFilterDtos(query.selection),
      thresholds: {
        overload_percent: thresholds.overloadPercent,
        voltage_unbalance_percent: thresholds.voltageUnbalancePercent,
        current_unbalance_percent: thresholds.currentUnbalancePercent,
      },
      summary: aggregated.summary,
      series: aggregated.series,
      transformers: aggregated.transformers,
    };
  }

  /**
   * What the user may read for this selection: resolveNodes (404 rules included) plus, for a
   * restricted user with device-level assignments, the authorized fuses of those nodes
   * (DEVICE_SCOPED_FUSES_SQL). Without device assignments node-level scope is exact: fuses = null.
   * The restriction fails closed: an empty list reads no event at all.
   */
  async resolveArea(
    scope: ScopeContext,
    selection: HistorySelection,
  ): Promise<HistoryArea> {
    const { nodes, allowed } = await this.resolveScopedElements<DeviceScopedFusesRow>(
      scope,
      selection,
      DEVICE_SCOPED_FUSES_SQL,
      (row) => row.fuses,
    );
    return { nodes, fuses: allowed };
  }

  /**
   * Authorized nodes and transformers (trafos.custom_id) for historical SMAC reads (SCRUM-323).
   * Reuses resolveNodes (including 404 overlap rules) and applies DEVICE_SCOPED_TRANSFORMERS_SQL
   * for restricted users with device-level assignments (fails closed).
   */
  async resolveTransformerArea(
    scope: ScopeContext,
    selection: HistorySelection,
  ): Promise<TransformerHistoryArea> {
    const { nodes, allowed } =
      await this.resolveScopedElements<DeviceScopedTransformersRow>(
        scope,
        selection,
        DEVICE_SCOPED_TRANSFORMERS_SQL,
        (row) => row.transformers,
      );
    return { nodes, transformers: allowed };
  }

  private async resolveScopedElements<R extends { has_device_scope: boolean }>(
    scope: ScopeContext,
    selection: HistorySelection,
    sql: string,
    elementsOf: (row: R) => string[] | null,
  ): Promise<{ nodes: string[]; allowed: string[] | null }> {
    const nodes = await this.resolveNodes(scope, selection);
    if (scope.kind !== 'restricted' || nodes.length === 0) {
      return { nodes, allowed: null };
    }

    const [row]: R[] = await this.nodesRepository.query(sql, [
      nodes,
      scope.userId,
    ]);
    if (row === undefined) {
      throw new Error('The device-scope query returned no row');
    }
    return {
      nodes,
      allowed: row.has_device_scope ? (elementsOf(row) ?? []) : null,
    };
  }

  /** Node names covered by the selection inside the scope; 404 (same body) for an invalid selection. */
  async resolveNodes(
    scope: ScopeContext,
    selection: HistorySelection,
  ): Promise<string[]> {
    const hasSelection = !isEmptySelection(selection);

    if (scope.kind === 'empty') {
      if (hasSelection) throw new NotFoundException(SELECTION_NOT_FOUND);
      return [];
    }

    if (hasSelection) await this.assertSelectionInScope(scope, selection);

    const query = this.nodesRepository
      .createQueryBuilder('node')
      .select(['node.name']);

    if (hasSelection) {
      query.andWhere(
        new Brackets((where) => {
          if (selection.circuitIds.length > 0) {
            where.orWhere('node.circuit_id IN (:...historyCircuitIds)', {
              historyCircuitIds: selection.circuitIds,
            });
          }
          if (selection.substationIds.length > 0) {
            where.orWhere(
              'node.circuit_id IN (SELECT c.id FROM public.circuits c WHERE c.substation_id IN (:...historySubstationIds))',
              { historySubstationIds: selection.substationIds },
            );
          }
          if (selection.zoneIds.length > 0) {
            where.orWhere(
              'node.circuit_id IN (SELECT c.id FROM public.circuits c JOIN public.substations s ON s.id = c.substation_id WHERE s.zone_id IN (:...historyZoneIds))',
              { historyZoneIds: selection.zoneIds },
            );
          }
          if (selection.nodes.length > 0) {
            where.orWhere('node.name IN (:...historyNodes)', {
              historyNodes: selection.nodes,
            });
          }
        }),
      );
    }

    applyNodeScope(query, 'node.name', scope);
    query.orderBy('node.name', 'ASC');

    return (await query.getMany()).map((node) => node.name);
  }

  /**
   * Every selected element must exist and, for a restricted user, overlap the assigned scope;
   * otherwise 404 with the same body for all causes.
   */
  private async assertSelectionInScope(
    scope: Exclude<ScopeContext, { kind: 'empty' }>,
    selection: HistorySelection,
  ): Promise<void> {
    const rows: SelectionOverlapRow[] = await this.nodesRepository.query(
      SELECTION_OVERLAP_SQL,
      [
        selection.zoneIds,
        selection.substationIds,
        selection.circuitIds,
        selection.nodes,
        scope.kind === 'restricted' ? scope.userId : null,
      ],
    );

    if (rows.length !== selectionSize(selection)) {
      throw new NotFoundException(SELECTION_NOT_FOUND);
    }
    if (
      scope.kind === 'restricted' &&
      rows.some((row) => row.overlaps_scope !== true)
    ) {
      throw new NotFoundException(SELECTION_NOT_FOUND);
    }
  }

  /**
   * Fuse-opening faults (F-48 to F-50 grouping, unchanged) of the area whose first opening is in
   * [from, to), each complete as of `asOf`: openings and closes after `to` are included, so phases,
   * end and state are those the live monitoring shows at `asOf`. Faults already open before `from`
   * are not returned. The read is exact (see HISTORY_FUSE_EVENTS_SQL); the window is
   * FAULT_GROUPING_WINDOW_MINUTES, read on every call (NF-09). Oldest first, ties by fuse set.
   */
  async fuseFaultsStartedIn(
    area: HistoryArea,
    range: HistoryFaultRange,
  ): Promise<FuseFault[]> {
    const { from, to, asOf } = range;
    if (
      !isValidDate(from) ||
      !isValidDate(to) ||
      !isValidDate(asOf) ||
      from.getTime() >= to.getTime()
    ) {
      throw new RangeError('from and to must be valid dates with from < to');
    }
    if (isEmptyArea(area)) return [];

    const windowMinutes = this.faultsService.getGroupingWindowMinutes();
    const lookback = new Date(from.getTime() - windowMinutes * MINUTE_MS);
    const readUntil = new Date(Math.max(to.getTime(), asOf.getTime()));

    const rows: HistoryFuseEventRow[] = await this.nodesRepository.query(
      HISTORY_FUSE_EVENTS_SQL,
      [
        [...area.nodes],
        FUSE_OPENING_PATTERN,
        lookback.toISOString(),
        from.toISOString(),
        to.toISOString(),
        readUntil.toISOString(),
        fusesParameter(area),
      ],
    );

    const events: FuseEvent[] = rows.map((row) => ({
      fusesSetId: Number(row.fuses_set_id),
      fuseId: row.fuse_id,
      phase: row.phase,
      type: row.is_set ? 'SET' : 'CLEAR',
      at: new Date(row.recorded_at),
    }));

    return groupFuseFaults(events, windowMinutes).filter(
      (fault) =>
        fault.startedAt.getTime() >= from.getTime() &&
        fault.startedAt.getTime() < to.getTime(),
    );
  }

  /**
   * Start instants of the loss-of-voltage episodes of the area (authorized fuses only, as
   * fuseFaultsStartedIn) that start in [from, to).
   */
  async noVoltageStartsIn(
    area: HistoryArea,
    from: Date,
    to: Date,
  ): Promise<Date[]> {
    if (isEmptyArea(area)) return [];

    const rows: HistoryNoVoltageStartRow[] = await this.nodesRepository.query(
      HISTORY_NO_VOLTAGE_STARTS_SQL,
      [
        [...area.nodes],
        NO_VOLTAGE_PATTERN,
        from.toISOString(),
        to.toISOString(),
        fusesParameter(area),
      ],
    );
    return rows.map((row) => new Date(row.started_at));
  }

  private async startsIn(
    area: HistoryArea,
    query: HistoryQuery,
    now: Date,
  ): Promise<{ fuseFaults: FuseFault[]; voltageAlarmStarts: Date[] }> {
    if (isEmptyArea(area)) {
      return { fuseFaults: [], voltageAlarmStarts: [] };
    }

    const [fuseFaults, voltageAlarmStarts] = await Promise.all([
      this.fuseFaultsStartedIn(area, {
        from: query.from,
        to: query.to,
        asOf: now,
      }),
      this.noVoltageStartsIn(area, query.from, query.to),
    ]);
    return { fuseFaults, voltageAlarmStarts };
  }
}

/**
 * SCRUM-284 · F-67: Distribution of grouped fuse-opening faults by single-, two- and
 * three-phase classification, reusing classifyFault from the live fault engine.
 */
export function countPhaseDistribution(
  faults: readonly FuseFault[],
): HistoryPhaseDistributionDto {
  const distribution: HistoryPhaseDistributionDto = {
    single_phase: 0,
    two_phase: 0,
    three_phase: 0,
    unclassified: 0,
  };

  for (const fault of faults) {
    const classification = classifyFault(
      fault.openings.map((opening) => opening.phase),
    );
    if (classification === 'MONOPHASIC') distribution.single_phase += 1;
    else if (classification === 'BIPHASIC') distribution.two_phase += 1;
    else if (classification === 'TRIPHASIC') distribution.three_phase += 1;
    else distribution.unclassified += 1;
  }

  return distribution;
}

function toFilterDtos(selection: HistorySelection): HistoryFilterDto[] {
  return [
    ...selection.zoneIds.map((id) => ({
      type: 'zone' as const,
      id: String(id),
    })),
    ...selection.substationIds.map((id) => ({
      type: 'substation' as const,
      id: String(id),
    })),
    ...selection.circuitIds.map((id) => ({
      type: 'circuit' as const,
      id: String(id),
    })),
    ...selection.nodes.map((id) => ({ type: 'node' as const, id })),
  ];
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/** No node, or a device-level restriction that authorizes no fuse: nothing can be read. */
function isEmptyArea(area: HistoryArea): boolean {
  return (
    area.nodes.length === 0 || (area.fuses !== null && area.fuses.length === 0)
  );
}

/** No node, or a device-level restriction that authorizes no transformer: nothing can be read. */
function isEmptyTransformerArea(area: TransformerHistoryArea): boolean {
  return (
    area.nodes.length === 0 ||
    (area.transformers !== null && area.transformers.length === 0)
  );
}

/** The $7 parameter of the historical reads: NULL = every fuse of the nodes. */
function fusesParameter(area: HistoryArea): string[] | null {
  return area.fuses === null ? null : [...area.fuses];
}

/** The $2 parameter of HISTORY_SCOPED_TRANSFORMERS_SQL: NULL = every transformer of the nodes. */
function transformersParameter(area: TransformerHistoryArea): string[] | null {
  return area.transformers === null ? null : [...area.transformers];
}
