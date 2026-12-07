import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import type { ResolvedDeviceAlertThresholds } from '../faults/device-alert-thresholds';
import { FaultsService } from '../faults/faults.service';
import { Node } from '../nodes/node.entity';
import { ScopeContext } from '../scope/scope.types';
import { HistoryQuery, HistorySelection } from './history-params';
import {
  DEVICE_SCOPED_TRANSFORMERS_SQL,
  SELECTION_OVERLAP_SQL,
} from './history-selection';
import { HistoryService } from './history.service';
import {
  HISTORY_SCOPED_TRANSFORMERS_SQL,
  HISTORY_SMAC_VC_SQL,
  type HistoryScopedTransformerRow,
  type HistorySmacVcRow,
} from './transformer-indicators';

const NO_SELECTION: HistorySelection = {
  zoneIds: [],
  substationIds: [],
  circuitIds: [],
  nodes: [],
};
const RESTRICTED: ScopeContext = { kind: 'restricted', userId: 7 };
const UNRESTRICTED: ScopeContext = { kind: 'unrestricted' };
const EMPTY: ScopeContext = { kind: 'empty' };

const NOW = new Date('2026-10-25T15:00:00.000Z');
const BASE_QUERY: HistoryQuery = {
  from: new Date('2026-10-21T00:00:00-05:00'),
  to: new Date('2026-10-23T00:00:00-05:00'),
  interval: 'day',
  selection: NO_SELECTION,
};

const DEFAULT_RESOLVED_THRESHOLDS: ResolvedDeviceAlertThresholds = {
  thresholds: {
    overloadPercent: 90,
    voltageUnbalancePercent: 2,
    currentUnbalancePercent: 10,
  },
  warnings: [],
};

function makeService(options: {
  nodes?: string[];
  queryHandler?: (sql: string, params?: unknown[]) => unknown;
  thresholds?: ResolvedDeviceAlertThresholds;
}) {
  const builder = {
    select: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    setParameter: jest.fn().mockReturnThis(),
    setParameters: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest
      .fn()
      .mockResolvedValue((options.nodes ?? []).map((name) => ({ name }))),
  };

  const query = jest.fn((sql: string, params?: unknown[]) =>
    Promise.resolve(
      options.queryHandler ? options.queryHandler(sql, params) : [],
    ),
  );

  const repository = {
    createQueryBuilder: jest.fn().mockReturnValue(builder),
    query,
  };

  const faultsService = {
    getGroupingWindowMinutes: jest.fn().mockReturnValue(5),
    getDeviceAlertThresholds: jest
      .fn()
      .mockReturnValue(options.thresholds ?? DEFAULT_RESOLVED_THRESHOLDS),
  };

  const service = new HistoryService(
    repository as unknown as Repository<Node>,
    faultsService as unknown as FaultsService,
  );

  return { service, query, faultsService };
}

describe('HistoryService.transformerIndicators (SCRUM-323 · F-71)', () => {
  it('returns empty indicators without hitting SQL when the user scope is empty and no filters are sent', async () => {
    const { service, query } = makeService({});

    const result = await service.transformerIndicators(EMPTY, BASE_QUERY, NOW);

    expect(query).not.toHaveBeenCalled();
    expect(result.generated_at).toBe(NOW.toISOString());
    expect(result.from).toBe(BASE_QUERY.from.toISOString());
    expect(result.to).toBe(BASE_QUERY.to.toISOString());
    expect(result.timezone).toBe('America/Bogota');
    expect(result.interval).toBe('day');
    expect(result.filters).toEqual([]);
    expect(result.thresholds).toEqual({
      overload_percent: 90,
      voltage_unbalance_percent: 2,
      current_unbalance_percent: 10,
    });
    expect(result.summary).toEqual({
      transformer_count: 0,
      transformers_with_data: 0,
      reading_count: 0,
      load_percent: { avg: null, max: null, min: null, count: 0 },
      vuf_percent: { avg: null, max: null, min: null, count: 0 },
      cuf_percent: { avg: null, max: null, min: null, count: 0 },
      exceedances: {
        overload: 0,
        voltage_unbalance: 0,
        current_unbalance: 0,
      },
    });
    expect(result.series).toHaveLength(2);
    expect(result.transformers).toEqual([]);
  });

  it('rejects out-of-scope or unknown filters with 404 (same body as GET /history)', async () => {
    const { service, query } = makeService({
      queryHandler: (sql) => {
        if (sql === SELECTION_OVERLAP_SQL) {
          return [{ type: 'circuit', id: '99', overlaps_scope: false }];
        }
        return [];
      },
    });

    const filteredQuery: HistoryQuery = {
      ...BASE_QUERY,
      selection: { ...NO_SELECTION, circuitIds: [99] },
    };

    await expect(
      service.transformerIndicators(RESTRICTED, filteredQuery, NOW),
    ).rejects.toThrow(new NotFoundException('Selected scope element not found'));

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(SELECTION_OVERLAP_SQL, [
      [],
      [],
      [99],
      [],
      7,
    ]);
  });

  it('enforces device-level transformer scope isolation and passes authorized custom_ids', async () => {
    const scopedTransformers: HistoryScopedTransformerRow[] = [
      {
        transformer_id: '0000100001-T1-3',
        node_id: '0000100001',
        circuit_id: 1,
        circuit_name: 'CTO 1',
        substation_id: 1,
        substation_name: 'S/E NORTE 1',
      },
    ];
    const smacRows: HistorySmacVcRow[] = [
      {
        transformer_id: '0000100001-T1-3',
        recorded_at: '2026-10-21T10:00:00-05:00',
        load_percent: '92.4',
        vuf_percent: '2.3',
        cuf_percent: '6.1',
      },
      {
        transformer_id: '0000100001-T1-3',
        recorded_at: '2026-10-22T10:00:00-05:00',
        load_percent: '77.6',
        vuf_percent: '1.1',
        cuf_percent: '4.9',
      },
    ];

    const { service, query } = makeService({
      nodes: ['0000100001'],
      queryHandler: (sql) => {
        if (sql === DEVICE_SCOPED_TRANSFORMERS_SQL) {
          return [
            { has_device_scope: true, transformers: ['0000100001-T1-3'] },
          ];
        }
        if (sql === HISTORY_SCOPED_TRANSFORMERS_SQL) {
          return scopedTransformers;
        }
        if (sql === HISTORY_SMAC_VC_SQL) {
          return smacRows;
        }
        return [];
      },
    });

    const result = await service.transformerIndicators(
      RESTRICTED,
      BASE_QUERY,
      NOW,
    );

    expect(query).toHaveBeenNthCalledWith(1, DEVICE_SCOPED_TRANSFORMERS_SQL, [
      ['0000100001'],
      7,
    ]);
    expect(query).toHaveBeenNthCalledWith(2, HISTORY_SCOPED_TRANSFORMERS_SQL, [
      ['0000100001'],
      ['0000100001-T1-3'],
    ]);
    expect(query).toHaveBeenNthCalledWith(3, HISTORY_SMAC_VC_SQL, [
      ['0000100001'],
      ['0000100001-T1-3'],
      BASE_QUERY.from.toISOString(),
      BASE_QUERY.to.toISOString(),
    ]);

    expect(result.summary).toEqual({
      transformer_count: 1,
      transformers_with_data: 1,
      reading_count: 2,
      load_percent: { avg: 85, max: 92.4, min: 77.6, count: 2 },
      vuf_percent: { avg: 1.7, max: 2.3, min: 1.1, count: 2 },
      cuf_percent: { avg: 5.5, max: 6.1, min: 4.9, count: 2 },
      exceedances: {
        overload: 1,
        voltage_unbalance: 1,
        current_unbalance: 0,
      },
    });
    expect(result.transformers).toHaveLength(1);
    expect(result.transformers[0].id).toBe('0000100001-T1-3');
  });

  it('fails closed when a restricted user has device-level assignments matching no transformer', async () => {
    const { service, query } = makeService({
      nodes: ['0000100001'],
      queryHandler: (sql) => {
        if (sql === DEVICE_SCOPED_TRANSFORMERS_SQL) {
          return [{ has_device_scope: true, transformers: [] }];
        }
        return [];
      },
    });

    const result = await service.transformerIndicators(
      RESTRICTED,
      BASE_QUERY,
      NOW,
    );

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(DEVICE_SCOPED_TRANSFORMERS_SQL, [
      ['0000100001'],
      7,
    ]);
    expect(result.summary.transformer_count).toBe(0);
    expect(result.summary.reading_count).toBe(0);
    expect(result.transformers).toEqual([]);
  });

  it('skips smac_vc_values query when scoped nodes have no transformers', async () => {
    const { service, query } = makeService({
      nodes: ['0000100001'],
      queryHandler: (sql) => {
        if (sql === HISTORY_SCOPED_TRANSFORMERS_SQL) return [];
        return [];
      },
    });

    const result = await service.transformerIndicators(
      UNRESTRICTED,
      BASE_QUERY,
      NOW,
    );

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(HISTORY_SCOPED_TRANSFORMERS_SQL, [
      ['0000100001'],
      null,
    ]);
    expect(result.summary.transformer_count).toBe(0);
    expect(result.transformers).toEqual([]);
  });

  it('returns normalized filters in canonical order (zone, substation, circuit, node)', async () => {
    const { service } = makeService({
      nodes: [],
      queryHandler: (sql) => {
        if (sql === SELECTION_OVERLAP_SQL) {
          return [
            { type: 'zone', id: '2', overlaps_scope: true },
            { type: 'substation', id: '5', overlaps_scope: true },
            { type: 'circuit', id: '9', overlaps_scope: true },
            { type: 'node', id: '0000100001', overlaps_scope: true },
          ];
        }
        return [];
      },
    });

    const result = await service.transformerIndicators(
      UNRESTRICTED,
      {
        ...BASE_QUERY,
        selection: {
          zoneIds: [2],
          substationIds: [5],
          circuitIds: [9],
          nodes: ['0000100001'],
        },
      },
      NOW,
    );

    expect(result.filters).toEqual([
      { type: 'zone', id: '2' },
      { type: 'substation', id: '5' },
      { type: 'circuit', id: '9' },
      { type: 'node', id: '0000100001' },
    ]);
  });
});
