import { LongestFaultDto } from '../dto/fault-indicators.dto';
import { type HistoryReport, toBogotaIso } from './history-report.service';

/**
 * SCRUM-327 · F-76, F-78: what the history exports contain, shared by the CSV and XLSX writers so
 * both formats always carry the same header fields, columns and rows. Only formatting happens here:
 * every value comes from HistoryReport (HistoryReportService), nothing is recalculated.
 * Instants are Bogotá local time (America/Bogota, UTC−05:00) as "YYYY-MM-DD HH:mm:ss".
 */

/** A cell: text, a number, or empty (null). */
export type CellValue = string | number | null;

export interface ReportTable {
  name: string;
  headers: string[];
  rows: CellValue[][];
}

interface ReportColumn<T> {
  header: string;
  value: (row: T) => CellValue;
}

const NOT_AVAILABLE = 'n/a';

const FILTER_LABELS = {
  zone: 'Zone',
  substation: 'Substation',
  circuit: 'Circuit',
  node: 'Node',
} as const;

/** "2025-04-01T10:00:00.000-05:00" (Bogotá ISO from the report metadata) → "2025-04-01 10:00:00". */
export function localDateTime(bogotaIso: string): string {
  return `${bogotaIso.slice(0, 10)} ${bogotaIso.slice(11, 19)}`;
}

/** A UTC instant of the indicators (ISO 8601) in Bogotá local time. */
function instantInBogota(iso: string): string {
  return localDateTime(toBogotaIso(new Date(iso)));
}

const FAULT_COLUMNS: ReadonlyArray<ReportColumn<LongestFaultDto>> = [
  { header: 'Fault ID', value: (fault) => fault.id },
  { header: 'Substation ID', value: (fault) => fault.substation_id },
  { header: 'Substation', value: (fault) => fault.substation_name },
  { header: 'Circuit ID', value: (fault) => fault.circuit_id },
  { header: 'Circuit', value: (fault) => fault.circuit_name },
  { header: 'Node', value: (fault) => fault.node },
  { header: 'Fuse set ID', value: (fault) => fault.fuses_set_id },
  { header: 'Branch', value: (fault) => fault.branch },
  { header: 'Classification', value: (fault) => fault.classification },
  { header: 'Phases', value: (fault) => fault.phases?.join('+') ?? null },
  { header: 'State', value: (fault) => fault.state },
  {
    header: 'Start (America/Bogota)',
    value: (fault) => instantInBogota(fault.started_at),
  },
  {
    header: 'End (America/Bogota)',
    value: (fault) =>
      fault.ended_at === null ? null : instantInBogota(fault.ended_at),
  },
  { header: 'Duration (seconds)', value: (fault) => fault.duration_seconds },
];

/** "Circuit: CTO 1 (3)"; a node is its own name. */
function filterText(filter: HistoryReport['metadata']['filter']): string {
  if (filter === null) return 'All authorized elements';
  const label = FILTER_LABELS[filter.type];
  return filter.type === 'node'
    ? `${label}: ${filter.name}`
    : `${label}: ${filter.name} (${filter.id})`;
}

/**
 * Header block (F-78), shared by every export format (CSV, XLSX and PDF): label and value pairs.
 * The minimum-duration line is only present when the filter is active, and states it (F-54).
 */
export function metadataRows(
  metadata: HistoryReport['metadata'],
): Array<[string, CellValue]> {
  const coverage = metadata.data_coverage;

  const rows: Array<[string, CellValue]> = [
    ['Report', 'Colbits historical fault report'],
    ['Requested by', metadata.requested_by],
    ['Generated at (America/Bogota)', localDateTime(metadata.generated_at)],
    ['Period from (America/Bogota)', localDateTime(metadata.period.from)],
    ['Period to (America/Bogota)', localDateTime(metadata.period.to)],
    ['Scope filter', filterText(metadata.filter)],
    ['Fault grouping window (minutes)', metadata.grouping_window_minutes],
  ];
  if (metadata.minimum_duration_filter.active) {
    rows.push([
      'Minimum duration filter',
      `Active (${metadata.minimum_duration_filter.threshold_minutes} minutes)`,
    ]);
  }
  rows.push(
    ['Data coverage (%)', coverage.percent ?? NOT_AVAILABLE],
    ['Data coverage devices', coverage.devices],
    ['Data coverage definition (provisional)', coverage.definition],
    ['Row definition (provisional)', metadata.row_definition.text],
    ['Scope', metadata.scope_note],
  );
  return rows;
}

/** Header block (metadataRows) followed by the indicators (F-68 to F-70): label and value pairs. */
export function summaryRows(report: HistoryReport): Array<[string, CellValue]> {
  const { indicators } = report;
  const rows = metadataRows(report.metadata);
  rows.push(
    ['Total faults', indicators.total_faults],
    [
      'Average duration (seconds)',
      indicators.duration.average_seconds ?? NOT_AVAILABLE,
    ],
    [
      'Maximum duration (seconds)',
      indicators.duration.max_seconds ?? NOT_AVAILABLE,
    ],
  );
  return rows;
}

/** Every fault of the report (no limit), oldest first; ties by fault id. */
export function faultTable(report: HistoryReport): ReportTable {
  const faults = [...report.indicators.longest_faults].sort(
    (a, b) =>
      Date.parse(a.started_at) - Date.parse(b.started_at) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    name: 'Faults',
    headers: FAULT_COLUMNS.map((column) => column.header),
    rows: faults.map((fault) => FAULT_COLUMNS.map((column) => column.value(fault))),
  };
}

/** The XLSX-only breakdowns, in the order and with the counts of the indicators (F-68, F-70). */
export function breakdownTables(report: HistoryReport): ReportTable[] {
  const { indicators } = report;
  return [
    {
      name: 'By substation',
      headers: ['Substation ID', 'Substation code', 'Substation', 'Faults'],
      rows: indicators.by_substation.map((item) => [
        item.substation_id,
        item.substation_code,
        item.substation_name,
        item.fault_count,
      ]),
    },
    {
      name: 'By circuit',
      headers: ['Circuit ID', 'Circuit', 'Substation ID', 'Substation', 'Faults'],
      rows: indicators.by_circuit.map((item) => [
        item.circuit_id,
        item.circuit_name,
        item.substation_id,
        item.substation_name,
        item.fault_count,
      ]),
    },
    {
      name: 'Node ranking',
      headers: ['Rank', 'Node', 'Circuit ID', 'Circuit', 'Substation', 'Faults'],
      rows: indicators.node_ranking.map((item, index) => [
        index + 1,
        item.node,
        item.circuit_id,
        item.circuit_name,
        item.substation_name,
        item.fault_count,
      ]),
    },
  ];
}

/** Download name: colbits-history-<from>-<to>.<extension>, Bogotá dates (ASCII only). */
export function reportFileName(
  report: Pick<HistoryReport, 'metadata'>,
  extension: string,
): string {
  const { from, to } = report.metadata.period;
  return `colbits-history-${from.slice(0, 10)}-${to.slice(0, 10)}.${extension}`;
}
