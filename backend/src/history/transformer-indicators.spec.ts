import type { DeviceAlertThresholds } from '../faults/device-alert-thresholds';
import { bucketsBetween } from './history-buckets';
import {
  type HistoryScopedTransformerRow,
  type HistorySmacVcRow,
  buildTransformerIndicators,
  finiteOrNull,
} from './transformer-indicators';

const DEFAULT_THRESHOLDS: DeviceAlertThresholds = {
  overloadPercent: 90,
  voltageUnbalancePercent: 2,
  currentUnbalancePercent: null,
};

const ALL_THRESHOLDS: DeviceAlertThresholds = {
  overloadPercent: 90,
  voltageUnbalancePercent: 2,
  currentUnbalancePercent: 10,
};

const EMPTY_STATS = { avg: null, max: null, min: null, count: 0 };

const trafo = (
  id: string,
  nodeId: string,
  circuitId: number,
): HistoryScopedTransformerRow => ({
  transformer_id: id,
  node_id: nodeId,
  circuit_id: circuitId,
  circuit_name: `CTO ${circuitId}`,
  substation_id: 10,
  substation_name: 'S/E NORTE 1',
});

const vcRow = (
  id: string,
  at: Date | string,
  load: number | string | null,
  vuf: number | string | null,
  cuf: number | string | null,
): HistorySmacVcRow => ({
  transformer_id: id,
  recorded_at: at,
  load_percent: load,
  vuf_percent: vuf,
  cuf_percent: cuf,
});

const T1 = trafo('0000100001-T1-3', '0000100001', 1);
const T2 = trafo('0000100002-T1-2', '0000100002', 2);
const T3 = trafo('0000100003-T1-3', '0000100003', 2);

describe('buildTransformerIndicators (SCRUM-323 · F-71)', () => {
  it('computes exact period summary, daily series, per-transformer stats, and ranking for a known SMAC fixture', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-23T00:00:00-05:00');
    const readings = [
      // Day 1 (Oct 21): T1 has 1 overload (> 90), 1 vuf (> 2), 1 cuf (> 10)
      vcRow(T1.transformer_id, '2026-10-21T08:00:00-05:00', '70.5', '1.5', '8.0'),
      vcRow(T1.transformer_id, '2026-10-21T16:00:00-05:00', '95.5', '2.5', '12.0'),
      // Day 2 (Oct 22): T2 values exactly on thresholds (90/2/10) do NOT count as exceedances
      vcRow(T2.transformer_id, '2026-10-22T10:00:00-05:00', '90', '2', '10'),
      vcRow(T2.transformer_id, '2026-10-22T14:00:00-05:00', '60', '1', '4'),
    ];

    const result = buildTransformerIndicators({
      buckets: bucketsBetween(from, to, 'day'),
      from,
      to,
      transformers: [T2, T3, T1],
      readings,
      thresholds: ALL_THRESHOLDS,
    });

    expect(result.summary).toEqual({
      transformer_count: 3,
      transformers_with_data: 2,
      reading_count: 4,
      load_percent: { avg: 79, max: 95.5, min: 60, count: 4 },
      vuf_percent: { avg: 1.75, max: 2.5, min: 1, count: 4 },
      cuf_percent: { avg: 8.5, max: 12, min: 4, count: 4 },
      exceedances: { overload: 1, voltage_unbalance: 1, current_unbalance: 1 },
    });

    expect(
      result.series.map((b) => [
        b.start,
        b.end,
        b.is_partial,
        b.reading_count,
        b.load_percent.avg,
        b.vuf_percent.max,
        b.cuf_percent.min,
      ]),
    ).toEqual([
      ['2026-10-21T05:00:00.000Z', '2026-10-22T05:00:00.000Z', false, 2, 83, 2.5, 8],
      ['2026-10-22T05:00:00.000Z', '2026-10-23T05:00:00.000Z', false, 2, 75, 2, 4],
    ]);

    expect(result.transformers.map((t) => [t.id, t.has_data, t.reading_count])).toEqual([
      [T1.transformer_id, true, 2],
      [T2.transformer_id, true, 2],
      [T3.transformer_id, false, 0],
    ]);
    expect(result.transformers[0].exceedances).toEqual({
      overload: 1,
      voltage_unbalance: 1,
      current_unbalance: 1,
    });
    expect(result.transformers[1].exceedances).toEqual({
      overload: 0,
      voltage_unbalance: 0,
      current_unbalance: 0,
    });
    expect(result.transformers[2].load_percent).toEqual(EMPTY_STATS);
    expect(result.transformers[2].vuf_percent).toEqual(EMPTY_STATS);
    expect(result.transformers[2].cuf_percent).toEqual(EMPTY_STATS);
  });

  it('enforces half-open [from, to) date isolation and ignores out-of-scope transformer rows', () => {
    const from = new Date('2026-10-21T12:00:00-05:00');
    const to = new Date('2026-10-22T12:00:00-05:00');
    const readings = [
      vcRow(T1.transformer_id, new Date(from.getTime() - 1), '150', '9', '30'),
      vcRow(T1.transformer_id, from, '50', '1.2', '5.5'),
      vcRow(T1.transformer_id, to, '140', '8', '25'),
      vcRow('9999999999-T9-3', '2026-10-21T15:00:00-05:00', '120', '7', '20'),
    ];

    const result = buildTransformerIndicators({
      buckets: bucketsBetween(from, to, 'day'),
      from,
      to,
      transformers: [T1],
      readings,
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(result.summary.reading_count).toBe(1);
    expect(result.summary.load_percent).toEqual({ avg: 50, max: 50, min: 50, count: 1 });
    expect(result.summary.exceedances).toEqual({
      overload: 0,
      voltage_unbalance: 0,
      current_unbalance: null,
    });
    expect(result.series.map((b) => [b.is_partial, b.reading_count])).toEqual([
      [true, 1],
      [true, 0],
    ]);
    expect(result.series[1].load_percent).toEqual(EMPTY_STATS);
  });

  it('handles missing and partial NULL measurements without coercing them to 0', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-22T00:00:00-05:00');
    const readings = [
      vcRow(T1.transformer_id, '2026-10-21T09:00:00-05:00', '80', null, ''),
      vcRow(T1.transformer_id, '2026-10-21T10:00:00-05:00', null, '1.8', 'NaN'),
      vcRow(T2.transformer_id, '2026-10-21T11:00:00-05:00', null, null, null),
    ];

    const result = buildTransformerIndicators({
      buckets: bucketsBetween(from, to, 'day'),
      from,
      to,
      transformers: [T1, T2],
      readings,
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(result.summary.transformers_with_data).toBe(1);
    expect(result.summary.reading_count).toBe(3);
    expect(result.summary.load_percent).toEqual({ avg: 80, max: 80, min: 80, count: 1 });
    expect(result.summary.vuf_percent).toEqual({ avg: 1.8, max: 1.8, min: 1.8, count: 1 });
    expect(result.summary.cuf_percent).toEqual(EMPTY_STATS);
    expect(result.transformers.map((t) => [t.id, t.has_data, t.reading_count])).toEqual([
      [T1.transformer_id, true, 2],
      [T2.transformer_id, false, 1],
    ]);
  });

  it('returns null stats and empty buckets when no transformers are in scope', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-22T00:00:00-05:00');

    const result = buildTransformerIndicators({
      buckets: bucketsBetween(from, to, 'day'),
      from,
      to,
      transformers: [],
      readings: [],
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(result.summary).toEqual({
      transformer_count: 0,
      transformers_with_data: 0,
      reading_count: 0,
      load_percent: EMPTY_STATS,
      vuf_percent: EMPTY_STATS,
      cuf_percent: EMPTY_STATS,
      exceedances: { overload: 0, voltage_unbalance: 0, current_unbalance: null },
    });
    expect(result.series).toHaveLength(1);
    expect(result.transformers).toEqual([]);
  });

  it('parses numeric values defensively in finiteOrNull', () => {
    expect(finiteOrNull(0)).toBe(0);
    expect(finiteOrNull('0')).toBe(0);
    expect(finiteOrNull(' 42.75 ')).toBe(42.75);
    expect([null, undefined, '', '   ', 'NaN', Infinity].map(finiteOrNull)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
