/** Wire format of GET /history/transformers (backend/src/history/dto/transformer-indicators.dto.ts · SCRUM-323). */

/** One SMAC percentage over a set of readings. Every value is `null` when there was no valid reading. */
export interface TransformerMetricStatsDto {
  avg: number | null
  max: number | null
  min: number | null
  count: number
}

export interface TransformerThresholdsDto {
  overload_percent: number
  voltage_unbalance_percent: number
  /** SMAC_CURRENT_UNBALANCE_PERCENT, 10 by default (TD-10); `null` means no threshold. */
  current_unbalance_percent: number | null
}

/** Readings strictly above each threshold; `current_unbalance` is `null` without a threshold. */
export interface TransformerExceedancesDto {
  overload: number
  voltage_unbalance: number
  current_unbalance: number | null
}

export interface TransformerMetricGroupDto {
  reading_count: number
  load_percent: TransformerMetricStatsDto
  vuf_percent: TransformerMetricStatsDto
  cuf_percent: TransformerMetricStatsDto
}

export interface TransformerSummaryDto extends TransformerMetricGroupDto {
  exceedances: TransformerExceedancesDto
  transformer_count: number
  transformers_with_data: number
}

/** A Bogotá day or week, half-open [start, end). */
export interface TransformerBucketDto extends TransformerMetricGroupDto {
  start: string
  end: string
  is_partial: boolean
}

export interface TransformerIndicatorDto extends TransformerMetricGroupDto {
  exceedances: TransformerExceedancesDto
  /** Stable transformer identifier (trafos.custom_id, F-75). */
  id: string
  node: string
  circuit_id: number
  circuit_name: string
  substation_id: number
  substation_name: string
  has_data: boolean
}

export interface TransformerIndicatorsResponseDto {
  generated_at: string
  from: string
  to: string
  timezone: string
  interval: 'day' | 'week'
  filters: { type: string; id: string }[]
  thresholds: TransformerThresholdsDto
  summary: TransformerSummaryDto
  series: TransformerBucketDto[]
  /** Most critical first: highest peak load, then voltage imbalance, then current imbalance; no data last. */
  transformers: TransformerIndicatorDto[]
}
