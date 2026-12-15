import {
  autoInterval,
  type HistoryInterval,
  type HistoryQuery,
  type HistorySelection,
} from '../../history/history-params';
import type {
  HistoryBucketDto,
  HistoryPhaseDistributionDto,
  HistoryResponseDto,
  HistoryTotalsDto,
} from '../../history/dto/history.dto';
import type {
  CircuitFaultCountDto,
  FaultDurationSummaryDto,
  LongestFaultDto,
  NodeFaultRankingDto,
  SubstationFaultCountDto,
} from '../dto/fault-indicators.dto';
import type { FaultIndicatorsQuery } from '../fault-indicators.service';
import type {
  HistoryReport,
  HistoryReportMetadata,
} from './history-report.service';

/**
 * SCRUM-329 · US26 (F-77, F-78, F-79, F-80): the shared data contract of the history PDF report.
 *
 * Every figure comes from an existing server calculation, copied as is; nothing is recalculated here.
 * The PDF shows the same sections as Historical Analysis, each with the rules of its own source:
 * - indicators (counts by substation and circuit, node ranking, longest faults, durations):
 *   GET /faults/indicators rules, through HistoryReportService.build;
 * - charts (fault trend, phase distribution): GET /history rules, through HistoryService.history.
 * `rules` states, per section, which faults are counted, over which period and whether the
 * minimum-duration filter applies.
 */

/** Rows of the node ranking and the longest faults, as on the Historical Analysis screen. */
export const PDF_RANKING_ROWS = 5;

export const INDICATORS_RULE =
  'Fallas de fusible agrupadas que se superponen con el periodo, ambos extremos incluidos, tras ' +
  'el filtro de duración mínima cuando está activo. Una falla aún abierta se mide hasta el fin ' +
  'del periodo o la hora del reporte, lo que ocurra primero.';

export const CHARTS_RULE =
  'Fallas de fusible agrupadas y alarmas de ausencia de tensión de los fusibles autorizados que ' +
  'inician en el periodo, fin excluido, contadas en su primera apertura. Cuando el filtro de ' +
  'duración mínima está activo, se aplica a las fallas de fusible y a la distribución por fases; ' +
  'las alarmas de ausencia de tensión nunca se filtran.';

export interface ReportSectionRules {
  /** overlapping: any part of the fault is in the period; started: its start is in the period. */
  counting: 'overlapping' | 'started';
  /** Bogotá local time. */
  period: { from: string; to: string; to_inclusive: boolean };
  minimum_duration_filter_applied: boolean;
  text: string;
}

export interface RankedRows<T> {
  /** The first PDF_RANKING_ROWS rows, in the source order. */
  rows: T[];
  /** Rows of the full ranking. */
  total: number;
}

export interface PdfReportIndicators {
  rules: ReportSectionRules;
  total_faults: number;
  duration: FaultDurationSummaryDto;
  by_substation: SubstationFaultCountDto[];
  by_circuit: CircuitFaultCountDto[];
  node_ranking: RankedRows<NodeFaultRankingDto>;
  longest_faults: RankedRows<LongestFaultDto>;
}

export interface PdfReportCharts {
  rules: ReportSectionRules;
  interval: HistoryInterval;
  totals: HistoryTotalsDto;
  series: HistoryBucketDto[];
  phase_distribution: HistoryPhaseDistributionDto;
}

export interface PdfReportData {
  metadata: HistoryReportMetadata;
  indicators: PdfReportIndicators;
  charts: PdfReportCharts;
}

/**
 * The GET /history query of the charts: the inclusive [from, to] of the report becomes the
 * half-open [from, to + 1 ms), the interval is chosen as GET /history chooses it, and the
 * minimum-duration filter of the report goes with it, so the charts match the screen's (F-54). For the
 * frontend's day ranges (to = last day 23:59:59.999) this is [first midnight, next midnight), the
 * same request the screen's charts make.
 *
 * Precision: the API and JavaScript dates have millisecond precision, recorded_at (timestamptz)
 * has microsecond precision. The indicators read up to `to` inclusive (recorded_at <= to), the
 * charts up to `to + 1 ms` exclusive, so the two differ only for an event in the last
 * sub-millisecond of the period (after to, before to + 1 ms): the charts count it, the indicators
 * do not. Telemetry and alarms are stored in whole seconds (none of the 6.3 million perf366
 * records has a fraction), so with the frontend's 23:59:59.999 ends both read the same events.
 */
export function chartQuery(
  query: Pick<FaultIndicatorsQuery, 'from' | 'to'> &
    Partial<
      Pick<FaultIndicatorsQuery, 'minDurationFilter' | 'minDurationMinutes'>
    >,
  selection: HistorySelection,
): HistoryQuery {
  const from = query.from;
  const to = new Date(query.to.getTime() + 1);
  return {
    from,
    to,
    interval: autoInterval(from, to),
    selection,
    minDurationFilter: query.minDurationFilter,
    minDurationMinutes: query.minDurationMinutes,
  };
}

/** The PDF data of a built report and the GET /history answer of its chartQuery. */
export function pdfReportData(
  report: HistoryReport,
  history: HistoryResponseDto,
  chartPeriod: { from: string; to: string },
): PdfReportData {
  const { metadata, indicators } = report;
  return {
    metadata,
    indicators: {
      rules: {
        counting: 'overlapping',
        period: { ...metadata.period, to_inclusive: true },
        minimum_duration_filter_applied:
          metadata.minimum_duration_filter.active,
        text: INDICATORS_RULE,
      },
      total_faults: indicators.total_faults,
      duration: indicators.duration,
      by_substation: indicators.by_substation,
      by_circuit: indicators.by_circuit,
      node_ranking: ranked(indicators.node_ranking),
      longest_faults: ranked(indicators.longest_faults),
    },
    charts: {
      rules: {
        counting: 'started',
        period: { ...chartPeriod, to_inclusive: false },
        // What GET /history says it applied, not what was asked for.
        minimum_duration_filter_applied: history.minimum_duration_filter.active,
        text: CHARTS_RULE,
      },
      interval: history.interval,
      totals: history.totals,
      series: history.series,
      phase_distribution: history.phase_distribution,
    },
  };
}

function ranked<T>(rows: readonly T[]): RankedRows<T> {
  return { rows: rows.slice(0, PDF_RANKING_ROWS), total: rows.length };
}
