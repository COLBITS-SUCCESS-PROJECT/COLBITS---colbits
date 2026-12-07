import { ApiProperty } from '@nestjs/swagger';
import { HISTORY_TIMEZONE } from '../history-buckets';
import { HISTORY_INTERVALS, type HistoryInterval } from '../history-params';
import { HistoryFilterDto } from './history.dto';

/**
 * SCRUM-323 · F-71: Response DTOs for GET /history/transformers.
 */

export class TransformerMetricStatsDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 74.25,
    description:
      'Arithmetic mean of recorded values over the scope/bucket (rounded to 2 decimals), or null when no valid values were recorded.',
  })
  avg: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 96.4,
    description:
      'Maximum recorded value as stored (TD-08), or null when no valid values were recorded.',
  })
  max: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 48.1,
    description:
      'Minimum recorded value as stored (TD-08), or null when no valid values were recorded.',
  })
  min: number | null;

  @ApiProperty({
    example: 12,
    description: 'Number of valid non-null readings for this metric.',
  })
  count: number;
}

export class TransformerThresholdsDto {
  @ApiProperty({
    example: 90,
    description:
      'Configured load_percent overload threshold (SMAC_OVERLOAD_PERCENT, default 90, CL-05 / NF-22).',
  })
  overload_percent: number;

  @ApiProperty({
    example: 2,
    description:
      'Configured vuf_percent voltage-imbalance threshold (SMAC_VOLTAGE_UNBALANCE_PERCENT, default 2, TD-09 / NF-22).',
  })
  voltage_unbalance_percent: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: null,
    description:
      'Configured cuf_percent current-imbalance threshold (SMAC_CURRENT_UNBALANCE_PERCENT), or null when unset/disabled (TD-10).',
  })
  current_unbalance_percent: number | null;
}

export class TransformerExceedancesDto {
  @ApiProperty({
    example: 2,
    description:
      'Number of readings with load_percent strictly above thresholds.overload_percent.',
  })
  overload: number;

  @ApiProperty({
    example: 1,
    description:
      'Number of readings with vuf_percent strictly above thresholds.voltage_unbalance_percent.',
  })
  voltage_unbalance: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: null,
    description:
      'Number of readings with cuf_percent strictly above thresholds.current_unbalance_percent, or null when that threshold is disabled (TD-10).',
  })
  current_unbalance: number | null;
}

export class TransformerIndicatorsSummaryDto {
  @ApiProperty({
    example: 3,
    description: 'Total authorized transformers inside the selected scope.',
  })
  transformer_count: number;

  @ApiProperty({
    example: 2,
    description:
      'Number of authorized transformers with at least one non-null load or imbalance reading in [from, to).',
  })
  transformers_with_data: number;

  @ApiProperty({
    example: 24,
    description:
      'Total SMAC voltage/current records (smac_vc_values) inside [from, to) across all authorized transformers.',
  })
  reading_count: number;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Aggregate load_percent indicators across the period.',
  })
  load_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description:
      'Aggregate voltage-imbalance (vuf_percent) indicators across the period.',
  })
  vuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description:
      'Aggregate current-imbalance (cuf_percent) indicators across the period.',
  })
  cuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerExceedancesDto,
    description:
      'Counts of readings exceeding the configured overload and imbalance thresholds across the period.',
  })
  exceedances: TransformerExceedancesDto;
}

export class TransformerHistoryBucketDto {
  @ApiProperty({
    format: 'date-time',
    example: '2026-10-21T05:00:00.000Z',
    description:
      'Inclusive start of the Bogota calendar bucket as a UTC instant. Half-open range [start, end).',
  })
  start: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-10-22T05:00:00.000Z',
    description: 'Exclusive end of the bucket as a UTC instant.',
  })
  end: string;

  @ApiProperty({
    example: false,
    description:
      'true when the bucket extends outside [from, to); only readings inside [max(start, from), min(end, to)) are included.',
  })
  is_partial: boolean;

  @ApiProperty({
    example: 8,
    description: 'Number of SMAC records in this bucket.',
  })
  reading_count: number;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'load_percent statistics for readings inside this bucket.',
  })
  load_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'vuf_percent statistics for readings inside this bucket.',
  })
  vuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'cuf_percent statistics for readings inside this bucket.',
  })
  cuf_percent: TransformerMetricStatsDto;
}

export class TransformerIndicatorDto {
  @ApiProperty({
    example: '0000100002-T1-2',
    description: 'Stable transformer identifier (trafos.custom_id, F-75).',
  })
  id: string;

  @ApiProperty({
    example: '0000100002',
    description: 'Node identifier (trafos.node_id).',
  })
  node: string;

  @ApiProperty({ example: 1 })
  circuit_id: number;

  @ApiProperty({ example: 'CTO 1' })
  circuit_name: string;

  @ApiProperty({ example: 1 })
  substation_id: number;

  @ApiProperty({ example: 'S/E NORTE 1' })
  substation_name: string;

  @ApiProperty({
    example: true,
    description:
      'true when at least one non-null load_percent, vuf_percent, or cuf_percent reading exists in [from, to).',
  })
  has_data: boolean;

  @ApiProperty({
    example: 12,
    description:
      'Number of SMAC records for this transformer inside [from, to).',
  })
  reading_count: number;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Period load_percent statistics for this transformer.',
  })
  load_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Period vuf_percent statistics for this transformer.',
  })
  vuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Period cuf_percent statistics for this transformer.',
  })
  cuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerExceedancesDto,
    description:
      'Number of readings exceeding configured thresholds for this transformer.',
  })
  exceedances: TransformerExceedancesDto;
}

export class TransformerHistoryIndicatorsResponseDto {
  @ApiProperty({
    format: 'date-time',
    example: '2026-11-20T15:20:00.000Z',
    description: 'Instant the indicators were computed.',
  })
  generated_at: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-10-21T05:00:00.000Z',
    description: 'Inclusive start of the requested half-open range [from, to).',
  })
  from: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-11-20T05:00:00.000Z',
    description: 'Exclusive end of the requested half-open range [from, to).',
  })
  to: string;

  @ApiProperty({
    enum: [HISTORY_TIMEZONE],
    example: HISTORY_TIMEZONE,
    description: 'Time zone of the buckets: America/Bogota (fixed UTC-05:00).',
  })
  timezone: typeof HISTORY_TIMEZONE;

  @ApiProperty({
    enum: [...HISTORY_INTERVALS],
    example: 'day',
    description:
      'Automatic bucket interval: day when to - from <= 62 days, otherwise week.',
  })
  interval: HistoryInterval;

  @ApiProperty({
    type: () => [HistoryFilterDto],
    description:
      'Normalized, de-duplicated scope selection. Empty means the whole user scope.',
  })
  filters: HistoryFilterDto[];

  @ApiProperty({
    type: () => TransformerThresholdsDto,
    description:
      'Overload and imbalance thresholds active at request time (NF-22).',
  })
  thresholds: TransformerThresholdsDto;

  @ApiProperty({
    type: () => TransformerIndicatorsSummaryDto,
    description: 'Scoped period summary across all authorized transformers.',
  })
  summary: TransformerIndicatorsSummaryDto;

  @ApiProperty({
    type: () => [TransformerHistoryBucketDto],
    description:
      'Contiguous Bogota calendar buckets covering [from, to), including buckets with no data.',
  })
  series: TransformerHistoryBucketDto[];

  @ApiProperty({
    type: () => [TransformerIndicatorDto],
    description:
      'Per-transformer period indicators sorted most critical first (highest max load, then max voltage imbalance, then max current imbalance; transformers without data last).',
  })
  transformers: TransformerIndicatorDto[];
}
