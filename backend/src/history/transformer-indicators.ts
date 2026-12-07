import type { DeviceAlertThresholds } from '../faults/device-alert-thresholds';
import type {
  TransformerExceedancesDto,
  TransformerHistoryBucketDto,
  TransformerIndicatorDto,
  TransformerIndicatorsSummaryDto,
  TransformerMetricStatsDto,
} from './dto/transformer-indicators.dto';
import type { HistoryBucket } from './history-buckets';

/**
 * SCRUM-323 · F-71: SQL reads and pure aggregation logic for transformer historical load and
 * voltage/current imbalance indicators.
 *
 * Values are taken directly from smac_vc_values (load_percent, vuf_percent, cuf_percent) without
 * recomputation (TD-08), read by stable trafos.custom_id so hardware replacements remain continuous
 * (F-75). Missing values (NULL / non-finite) are excluded from averages/extrema and never coerced
 * to 0.
 */

/**
 * Authorized transformers inside the resolved nodes ($1 text[]) and optional device-scoped
 * transformer allow-list ($2 text[] or NULL for every transformer of those nodes).
 */
export const HISTORY_SCOPED_TRANSFORMERS_SQL = `
  SELECT t.custom_id AS transformer_id,
         t.node_id,
         c.id AS circuit_id,
         c.name AS circuit_name,
         s.id AS substation_id,
         s.name AS substation_name
  FROM public.trafos t
  JOIN public.nodes n ON n.name = t.node_id
  JOIN public.circuits c ON c.id = n.circuit_id
  JOIN public.substations s ON s.id = c.substation_id
  WHERE t.node_id = ANY($1::text[])
    AND ($2::text[] IS NULL OR t.custom_id = ANY($2::text[]))
  ORDER BY t.custom_id ASC
`;

/**
 * SMAC load and imbalance records for the authorized transformers ($2 text[], with node prefixes
 * $1 text[] for idx_smac_vc_node) inside the half-open period [$3, $4).
 */
export const HISTORY_SMAC_VC_SQL = `
  SELECT v.custom_id AS transformer_id,
         v.recorded_at,
         v.load_percent,
         v.vuf_percent,
         v.cuf_percent
  FROM public.smac_vc_values v
  WHERE left(v.custom_id, 10) = ANY($1::text[])
    AND v.custom_id = ANY($2::text[])
    AND v.recorded_at >= $3::timestamptz
    AND v.recorded_at < $4::timestamptz
  ORDER BY v.custom_id ASC, v.recorded_at ASC
`;

export interface HistoryScopedTransformerRow {
  transformer_id: string;
  node_id: string;
  circuit_id: number | string;
  circuit_name: string;
  substation_id: number | string;
  substation_name: string;
}

export interface HistorySmacVcRow {
  transformer_id: string;
  recorded_at: Date | string;
  load_percent: number | string | null;
  vuf_percent: number | string | null;
  cuf_percent: number | string | null;
}

export interface BuildTransformerIndicatorsInput {
  buckets: readonly HistoryBucket[];
  from: Date;
  to: Date;
  transformers: readonly HistoryScopedTransformerRow[];
  readings: readonly HistorySmacVcRow[];
  thresholds: DeviceAlertThresholds;
}

export interface AggregatedTransformerIndicators {
  summary: TransformerIndicatorsSummaryDto;
  series: TransformerHistoryBucketDto[];
  transformers: TransformerIndicatorDto[];
}

class MetricAccumulator {
  sum = 0;
  min = Infinity;
  max = -Infinity;
  count = 0;

  add(value: number | null): void {
    if (value === null) return;
    this.sum += value;
    if (value < this.min) this.min = value;
    if (value > this.max) this.max = value;
    this.count += 1;
  }

  toDto(): TransformerMetricStatsDto {
    if (this.count === 0) {
      return { avg: null, max: null, min: null, count: 0 };
    }
    return {
      avg: roundMetric(this.sum / this.count),
      max: this.max,
      min: this.min,
      count: this.count,
    };
  }
}

class ExceedanceAccumulator {
  overload = 0;
  voltageUnbalance = 0;
  currentUnbalance = 0;

  add(
    load: number | null,
    vuf: number | null,
    cuf: number | null,
    thresholds: DeviceAlertThresholds,
  ): void {
    if (load !== null && load > thresholds.overloadPercent) {
      this.overload += 1;
    }
    if (vuf !== null && vuf > thresholds.voltageUnbalancePercent) {
      this.voltageUnbalance += 1;
    }
    if (
      thresholds.currentUnbalancePercent !== null &&
      cuf !== null &&
      cuf > thresholds.currentUnbalancePercent
    ) {
      this.currentUnbalance += 1;
    }
  }

  toDto(thresholds: DeviceAlertThresholds): TransformerExceedancesDto {
    return {
      overload: this.overload,
      voltage_unbalance: this.voltageUnbalance,
      current_unbalance:
        thresholds.currentUnbalancePercent === null
          ? null
          : this.currentUnbalance,
    };
  }
}

interface TransformerAccumulator {
  meta: HistoryScopedTransformerRow;
  readingCount: number;
  load: MetricAccumulator;
  vuf: MetricAccumulator;
  cuf: MetricAccumulator;
  exceedances: ExceedanceAccumulator;
}

/** NULL / blank / non-finite stays null (never coerced to 0). */
export function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function roundMetric(value: number): number {
  return Number(value.toFixed(2));
}

/**
 * Pure period aggregation for F-71:
 * - Only counts readings belonging to `transformers` with `from <= recorded_at < to`.
 * - Preserves every scoped transformer (marking missing data with `has_data: false` and nulls).
 * - Preserves every bucket of `buckets` (marking empty buckets with `reading_count: 0` and nulls).
 */
export function buildTransformerIndicators(
  input: BuildTransformerIndicatorsInput,
): AggregatedTransformerIndicators {
  const { buckets, from, to, transformers, readings, thresholds } = input;
  const fromMs = from.getTime();
  const toMs = to.getTime();

  const summaryLoad = new MetricAccumulator();
  const summaryVuf = new MetricAccumulator();
  const summaryCuf = new MetricAccumulator();
  const summaryExceedances = new ExceedanceAccumulator();
  let summaryReadingCount = 0;

  const bucketAccumulators = buckets.map((bucket) => ({
    bucket,
    readingCount: 0,
    load: new MetricAccumulator(),
    vuf: new MetricAccumulator(),
    cuf: new MetricAccumulator(),
  }));

  const transformerMap = new Map<string, TransformerAccumulator>();
  for (const row of transformers) {
    if (transformerMap.has(row.transformer_id)) continue;
    transformerMap.set(row.transformer_id, {
      meta: row,
      readingCount: 0,
      load: new MetricAccumulator(),
      vuf: new MetricAccumulator(),
      cuf: new MetricAccumulator(),
      exceedances: new ExceedanceAccumulator(),
    });
  }

  const bucketIndexOf = (instantMs: number): number => {
    let low = 0;
    let high = buckets.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (instantMs < buckets[mid].start.getTime()) {
        high = mid - 1;
      } else if (instantMs >= buckets[mid].end.getTime()) {
        low = mid + 1;
      } else {
        return mid;
      }
    }
    return -1;
  };

  for (const row of readings) {
    const acc = transformerMap.get(row.transformer_id);
    if (!acc) continue;

    const instantMs = new Date(row.recorded_at).getTime();
    if (Number.isNaN(instantMs) || instantMs < fromMs || instantMs >= toMs) {
      continue;
    }

    const load = finiteOrNull(row.load_percent);
    const vuf = finiteOrNull(row.vuf_percent);
    const cuf = finiteOrNull(row.cuf_percent);

    summaryReadingCount += 1;
    summaryLoad.add(load);
    summaryVuf.add(vuf);
    summaryCuf.add(cuf);
    summaryExceedances.add(load, vuf, cuf, thresholds);

    acc.readingCount += 1;
    acc.load.add(load);
    acc.vuf.add(vuf);
    acc.cuf.add(cuf);
    acc.exceedances.add(load, vuf, cuf, thresholds);

    const bucketIndex = bucketIndexOf(instantMs);
    if (bucketIndex >= 0) {
      const bucketAcc = bucketAccumulators[bucketIndex];
      bucketAcc.readingCount += 1;
      bucketAcc.load.add(load);
      bucketAcc.vuf.add(vuf);
      bucketAcc.cuf.add(cuf);
    }
  }

  const transformerDtos: TransformerIndicatorDto[] = [
    ...transformerMap.values(),
  ]
    .map((acc) => ({
      id: acc.meta.transformer_id,
      node: acc.meta.node_id,
      circuit_id: Number(acc.meta.circuit_id),
      circuit_name: acc.meta.circuit_name,
      substation_id: Number(acc.meta.substation_id),
      substation_name: acc.meta.substation_name,
      has_data: acc.load.count > 0 || acc.vuf.count > 0 || acc.cuf.count > 0,
      reading_count: acc.readingCount,
      load_percent: acc.load.toDto(),
      vuf_percent: acc.vuf.toDto(),
      cuf_percent: acc.cuf.toDto(),
      exceedances: acc.exceedances.toDto(thresholds),
    }))
    .sort(compareTransformerIndicators);

  const transformersWithData = transformerDtos.filter((t) => t.has_data).length;

  return {
    summary: {
      transformer_count: transformerDtos.length,
      transformers_with_data: transformersWithData,
      reading_count: summaryReadingCount,
      load_percent: summaryLoad.toDto(),
      vuf_percent: summaryVuf.toDto(),
      cuf_percent: summaryCuf.toDto(),
      exceedances: summaryExceedances.toDto(thresholds),
    },
    series: bucketAccumulators.map((item) => ({
      start: item.bucket.start.toISOString(),
      end: item.bucket.end.toISOString(),
      is_partial: item.bucket.isPartial,
      reading_count: item.readingCount,
      load_percent: item.load.toDto(),
      vuf_percent: item.vuf.toDto(),
      cuf_percent: item.cuf.toDto(),
    })),
    transformers: transformerDtos,
  };
}

function compareNullableDesc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function compareTransformerIndicators(
  a: TransformerIndicatorDto,
  b: TransformerIndicatorDto,
): number {
  if (a.has_data !== b.has_data) return a.has_data ? -1 : 1;
  return (
    compareNullableDesc(a.load_percent.max, b.load_percent.max) ||
    compareNullableDesc(a.vuf_percent.max, b.vuf_percent.max) ||
    compareNullableDesc(a.cuf_percent.max, b.cuf_percent.max) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
