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

const ENABLED_ALL_THRESHOLDS: DeviceAlertThresholds = {
  overloadPercent: 90,
  voltageUnbalancePercent: 2,
  currentUnbalancePercent: 10,
};

const T1: HistoryScopedTransformerRow = {
  transformer_id: '0000100001-T1-3',
  node_id: '0000100001',
  circuit_id: 1,
  circuit_name: 'CTO 1',
  substation_id: 10,
  substation_name: 'S/E NORTE 1',
};

const T2: HistoryScopedTransformerRow = {
  transformer_id: '0000100002-T1-2',
  node_id: '0000100002',
  circuit_id: 2,
  circuit_name: 'CTO 2',
  substation_id: 10,
  substation_name: 'S/E NORTE 1',
};

const T3_NO_DATA: HistoryScopedTransformerRow = {
  transformer_id: '0000100003-T1-3',
  node_id: '0000100003',
  circuit_id: 2,
  circuit_name: 'CTO 2',
  substation_id: 10,
  substation_name: 'S/E NORTE 1',
};

describe('buildTransformerIndicators (SCRUM-323 · F-71)', () => {
  it('computes exact period summary, daily series, per-transformer stats, and ranking for a known SMAC fixture', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-23T00:00:00-05:00');
    const buckets = bucketsBetween(from, to, 'day');

    const readings: HistorySmacVcRow[] = [
      // Day 1 (Oct 21 Bogota): T1 has two readings (1 overload, 1 vuf > 2, 1 cuf > 10)
      {
        transformer_id: T1.transformer_id,
        recorded_at: '2026-10-21T08:00:00-05:00',
        load_percent: '70.5',
        vuf_percent: '1.5',
        cuf_percent: '8.0',
      },
      {
        transformer_id: T1.transformer_id,
        recorded_at: '2026-10-21T16:00:00-05:00',
        load_percent: '95.5',
        vuf_percent: '2.5',
        cuf_percent: '12.0',
      },
      // Day 2 (Oct 22 Bogota): T2 has two readings (values equal to thresholds 90/2/10 do NOT exceed)
      {
        transformer_id: T2.transformer_id,
        recorded_at: '2026-10-22T10:00:00-05:00',
        load_percent: '90',
        vuf_percent: '2',
        cuf_percent: '10',
      },
      {
        transformer_id: T2.transformer_id,
        recorded_at: '2026-10-22T14:00:00-05:00',
        load_percent: '60',
        vuf_percent: '1',
        cuf_percent: '4',
      },
    ];

    const result = buildTransformerIndicators({
      buckets,
      from,
      to,
      transformers: [T2, T3_NO_DATA, T1],
      readings,
      thresholds: ENABLED_ALL_THRESHOLDS,
    });

    expect(result.summary).toEqual({
      transformer_count: 3,
      transformers_with_data: 2,
      reading_count: 4,
      load_percent: { avg: 79, max: 95.5, min: 60, count: 4 },
      vuf_percent: { avg: 1.75, max: 2.5, min: 1, count: 4 },
      cuf_percent: { avg: 8.5, max: 12, min: 4, count: 4 },
      exceedances: {
        overload: 1,
        voltage_unbalance: 1,
        current_unbalance: 1,
      },
    });

    expect(result.series).toEqual([
      {
        start: '2026-10-21T05:00:00.000Z',
        end: '2026-10-22T05:00:00.000Z',
        is_partial: false,
        reading_count: 2,
        load_percent: { avg: 83, max: 95.5, min: 70.5, count: 2 },
        vuf_percent: { avg: 2, max: 2.5, min: 1.5, count: 2 },
        cuf_percent: { avg: 10, max: 12, min: 8, count: 2 },
      },
      {
        start: '2026-10-22T05:00:00.000Z',
        end: '2026-10-23T05:00:00.000Z',
        is_partial: false,
        reading_count: 2,
        load_percent: { avg: 75, max: 90, min: 60, count: 2 },
        vuf_percent: { avg: 1.5, max: 2, min: 1, count: 2 },
        cuf_percent: { avg: 7, max: 10, min: 4, count: 2 },
      },
    ]);

    // Ranked most critical first: T1 (max load 95.5), T2 (max load 90), T3 (no data last)
    expect(result.transformers.map((item) => item.id)).toEqual([
      T1.transformer_id,
      T2.transformer_id,
      T3_NO_DATA.transformer_id,
    ]);
    expect(result.transformers[0]).toEqual({
      id: T1.transformer_id,
      node: T1.node_id,
      circuit_id: 1,
      circuit_name: 'CTO 1',
      substation_id: 10,
      substation_name: 'S/E NORTE 1',
      has_data: true,
      reading_count: 2,
      load_percent: { avg: 83, max: 95.5, min: 70.5, count: 2 },
      vuf_percent: { avg: 2, max: 2.5, min: 1.5, count: 2 },
      cuf_percent: { avg: 10, max: 12, min: 8, count: 2 },
      exceedances: {
        overload: 1,
        voltage_unbalance: 1,
        current_unbalance: 1,
      },
    });
    expect(result.transformers[1].exceedances).toEqual({
      overload: 0,
      voltage_unbalance: 0,
      current_unbalance: 0,
    });
    expect(result.transformers[2]).toEqual({
      id: T3_NO_DATA.transformer_id,
      node: T3_NO_DATA.node_id,
      circuit_id: 2,
      circuit_name: 'CTO 2',
      substation_id: 10,
      substation_name: 'S/E NORTE 1',
      has_data: false,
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
  });

  it('enforces half-open [from, to) date isolation and ignores out-of-scope transformer rows', () => {
    const from = new Date('2026-10-21T12:00:00-05:00');
    const to = new Date('2026-10-22T12:00:00-05:00');
    const buckets = bucketsBetween(from, to, 'day');

    const readings: HistorySmacVcRow[] = [
      // 1ms before from -> excluded
      {
        transformer_id: T1.transformer_id,
        recorded_at: new Date(from.getTime() - 1),
        load_percent: '150',
        vuf_percent: '9',
        cuf_percent: '30',
      },
      // Exactly at from -> included
      {
        transformer_id: T1.transformer_id,
        recorded_at: from,
        load_percent: '50',
        vuf_percent: '1.2',
        cuf_percent: '5.5',
      },
      // Exactly at to -> excluded (half-open)
      {
        transformer_id: T1.transformer_id,
        recorded_at: to,
        load_percent: '140',
        vuf_percent: '8',
        cuf_percent: '25',
      },
      // Out-of-scope transformer inside range -> excluded
      {
        transformer_id: '9999999999-T9-3',
        recorded_at: '2026-10-21T15:00:00-05:00',
        load_percent: '120',
        vuf_percent: '7',
        cuf_percent: '20',
      },
    ];

    const result = buildTransformerIndicators({
      buckets,
      from,
      to,
      transformers: [T1],
      readings,
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(result.summary.reading_count).toBe(1);
    expect(result.summary.load_percent).toEqual({
      avg: 50,
      max: 50,
      min: 50,
      count: 1,
    });
    expect(result.summary.exceedances).toEqual({
      overload: 0,
      voltage_unbalance: 0,
      current_unbalance: null,
    });
    expect(result.series[0].is_partial).toBe(true);
    expect(result.series[0].reading_count).toBe(1);
    expect(result.series[1].is_partial).toBe(true);
    expect(result.series[1].reading_count).toBe(0);
    expect(result.series[1].load_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });
  });

  it('handles missing and partial NULL measurements without coercing them to 0', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-22T00:00:00-05:00');
    const buckets = bucketsBetween(from, to, 'day');

    const readings: HistorySmacVcRow[] = [
      {
        transformer_id: T1.transformer_id,
        recorded_at: '2026-10-21T09:00:00-05:00',
        load_percent: '80',
        vuf_percent: null,
        cuf_percent: '',
      },
      {
        transformer_id: T1.transformer_id,
        recorded_at: '2026-10-21T10:00:00-05:00',
        load_percent: null,
        vuf_percent: '1.8',
        cuf_percent: 'NaN',
      },
      // Row on T2 with all three measurements NULL -> does not mark has_data = true
      {
        transformer_id: T2.transformer_id,
        recorded_at: '2026-10-21T11:00:00-05:00',
        load_percent: null,
        vuf_percent: null,
        cuf_percent: null,
      },
    ];

    const result = buildTransformerIndicators({
      buckets,
      from,
      to,
      transformers: [T1, T2],
      readings,
      thresholds: DEFAULT_THRESHOLDS,
    });

    expect(result.summary.transformer_count).toBe(2);
    expect(result.summary.transformers_with_data).toBe(1);
    expect(result.summary.reading_count).toBe(3);
    expect(result.summary.load_percent).toEqual({
      avg: 80,
      max: 80,
      min: 80,
      count: 1,
    });
    expect(result.summary.vuf_percent).toEqual({
      avg: 1.8,
      max: 1.8,
      min: 1.8,
      count: 1,
    });
    expect(result.summary.cuf_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });
    expect(result.transformers[0].id).toBe(T1.transformer_id);
    expect(result.transformers[0].has_data).toBe(true);
    expect(result.transformers[1].id).toBe(T2.transformer_id);
    expect(result.transformers[1].has_data).toBe(false);
    expect(result.transformers[1].reading_count).toBe(1);
  });

  it('returns null stats and empty buckets when no transformers are in scope', () => {
    const from = new Date('2026-10-21T00:00:00-05:00');
    const to = new Date('2026-10-22T00:00:00-05:00');
    const buckets = bucketsBetween(from, to, 'day');

    const result = buildTransformerIndicators({
      buckets,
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
      load_percent: { avg: null, max: null, min: null, count: 0 },
      vuf_percent: { avg: null, max: null, min: null, count: 0 },
      cuf_percent: { avg: null, max: null, min: null, count: 0 },
      exceedances: {
        overload: 0,
        voltage_unbalance: 0,
        current_unbalance: null,
      },
    });
    expect(result.series).toHaveLength(1);
    expect(result.series[0].reading_count).toBe(0);
    expect(result.transformers).toEqual([]);
  });

  it('parses numeric values defensively in finiteOrNull', () => {
    expect(finiteOrNull(0)).toBe(0);
    expect(finiteOrNull('0')).toBe(0);
    expect(finiteOrNull(' 42.75 ')).toBe(42.75);
    expect(finiteOrNull(null)).toBeNull();
    expect(finiteOrNull(undefined)).toBeNull();
    expect(finiteOrNull('')).toBeNull();
    expect(finiteOrNull('   ')).toBeNull();
    expect(finiteOrNull('NaN')).toBeNull();
    expect(finiteOrNull(Infinity)).toBeNull();
  });
});
