import { ApiProperty, PickType } from '@nestjs/swagger';
import { HistoryResponseDto } from './history.dto';

/**
 * SCRUM-323 · F-71: Response DTOs for GET /history/transformers.
 */

export class TransformerMetricStatsDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 74.25,
    description:
      'Arithmetic mean of recorded values (rounded to 2 decimals), or null when no valid values were recorded.',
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
      'Readings with load_percent strictly above thresholds.overload_percent.',
  })
  overload: number;

  @ApiProperty({
    example: 1,
    description:
      'Readings with vuf_percent strictly above thresholds.voltage_unbalance_percent.',
  })
  voltage_unbalance: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: null,
    description:
      'Readings with cuf_percent strictly above thresholds.current_unbalance_percent, or null when disabled (TD-10).',
  })
  current_unbalance: number | null;
}

/** Shared SMAC metric stats and reading count across summary, buckets, and per-transformer entries. */
export class TransformerMetricGroupDto {
  @ApiProperty({
    example: 12,
    description: 'Number of SMAC voltage/current records (smac_vc_values).',
  })
  reading_count: number;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'load_percent statistics.',
  })
  load_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Voltage-imbalance (vuf_percent) statistics.',
  })
  vuf_percent: TransformerMetricStatsDto;

  @ApiProperty({
    type: () => TransformerMetricStatsDto,
    description: 'Current-imbalance (cuf_percent) statistics.',
  })
  cuf_percent: TransformerMetricStatsDto;
}

export class TransformerMetricWithExceedancesDto extends TransformerMetricGroupDto {
  @ApiProperty({
    type: () => TransformerExceedancesDto,
    description:
      'Counts of readings exceeding configured overload and imbalance thresholds.',
  })
  exceedances: TransformerExceedancesDto;
}

export class TransformerIndicatorsSummaryDto extends TransformerMetricWithExceedancesDto {
  @ApiProperty({
    example: 3,
    description: 'Total authorized transformers inside the selected scope.',
  })
  transformer_count: number;

  @ApiProperty({
    example: 2,
    description:
      'Authorized transformers with at least one non-null load or imbalance reading in [from, to).',
  })
  transformers_with_data: number;
}

export class TransformerHistoryBucketDto extends TransformerMetricGroupDto {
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
}

export class TransformerIndicatorDto extends TransformerMetricWithExceedancesDto {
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
}

export class TransformerHistoryIndicatorsResponseDto extends PickType(
  HistoryResponseDto,
  ['generated_at', 'from', 'to', 'timezone', 'interval', 'filters'] as const,
) {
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
