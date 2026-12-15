import { LongestFaultDto } from '../dto/fault-indicators.dto';
import type { FaultClassification } from '../fault-classification';
import type { FaultState } from '../fault-grouping';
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

/** What a fault row needs besides the fault: the report period start (Bogota ISO, metadata). */
interface FaultRowContext {
  periodFrom: string;
}

interface ReportColumn<T> {
  header: string;
  value: (row: T, context: FaultRowContext) => CellValue;
}

/** Title of every export (CSV, XLSX and PDF). */
export const REPORT_TITLE = 'Reporte histórico de fallas Colbits';

/** Shown for a value that does not exist ("no disponible"). */
export const NOT_AVAILABLE = 'N/D';

const FILTER_LABELS = {
  zone: 'Zona',
  substation: 'Subestación',
  circuit: 'Circuito',
  node: 'Nodo',
} as const;

/** Spanish labels of the classification and state codes, as on the Historical Analysis screen. */
export const CLASSIFICATION_LABELS: Record<FaultClassification, string> = {
  MONOPHASIC: 'Monofásica',
  BIPHASIC: 'Bifásica',
  TRIPHASIC: 'Trifásica',
};
export const STATE_LABELS: Record<FaultState, string> = {
  OPEN: 'Abierta',
  RESOLVED: 'Resuelta',
};

/** "2025-04-01T10:00:00.000-05:00" (Bogotá ISO from the report metadata) → "2025-04-01 10:00:00". */
export function localDateTime(bogotaIso: string): string {
  return `${bogotaIso.slice(0, 10)} ${bogotaIso.slice(11, 19)}`;
}

/**
 * DEC-EXP §2 (F-76): "Sí" when the fault started before the period and is in the report because it
 * overlaps it; "No" otherwise. `periodFrom`: the period start, any ISO 8601 instant.
 */
export function startedBeforeLabel(
  fault: Pick<LongestFaultDto, 'started_at'>,
  periodFrom: string,
): string {
  return Date.parse(fault.started_at) < Date.parse(periodFrom) ? 'Sí' : 'No';
}

/** A UTC instant of the indicators (ISO 8601) in Bogotá local time. */
function instantInBogota(iso: string): string {
  return localDateTime(toBogotaIso(new Date(iso)));
}

const FAULT_COLUMNS: ReadonlyArray<ReportColumn<LongestFaultDto>> = [
  { header: 'ID de falla', value: (fault) => fault.id },
  { header: 'ID de subestación', value: (fault) => fault.substation_id },
  { header: 'Subestación', value: (fault) => fault.substation_name },
  { header: 'ID de circuito', value: (fault) => fault.circuit_id },
  { header: 'Circuito', value: (fault) => fault.circuit_name },
  { header: 'Nodo', value: (fault) => fault.node },
  { header: 'ID de juego de fusibles', value: (fault) => fault.fuses_set_id },
  { header: 'Ramal', value: (fault) => fault.branch },
  {
    header: 'Clasificación',
    value: (fault) =>
      fault.classification === null
        ? null
        : CLASSIFICATION_LABELS[fault.classification],
  },
  { header: 'Fases', value: (fault) => fault.phases?.join('+') ?? null },
  { header: 'Estado', value: (fault) => STATE_LABELS[fault.state] },
  {
    header: 'Inicio (America/Bogota)',
    value: (fault) => instantInBogota(fault.started_at),
  },
  {
    header: 'Inició antes del periodo',
    value: (fault, { periodFrom }) => startedBeforeLabel(fault, periodFrom),
  },
  {
    header: 'Fin (America/Bogota)',
    value: (fault) =>
      fault.ended_at === null ? null : instantInBogota(fault.ended_at),
  },
  { header: 'Duración (segundos)', value: (fault) => fault.duration_seconds },
];

/** "Circuito: CTO 1 (3)"; a node is its own name. */
function filterText(filter: HistoryReport['metadata']['filter']): string {
  if (filter === null) return 'Todos los elementos autorizados';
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
    ['Reporte', REPORT_TITLE],
    ['Solicitado por', metadata.requested_by],
    ['Generado el (America/Bogota)', localDateTime(metadata.generated_at)],
    ['Periodo desde (America/Bogota)', localDateTime(metadata.period.from)],
    ['Periodo hasta (America/Bogota)', localDateTime(metadata.period.to)],
    ['Filtro de alcance', filterText(metadata.filter)],
    ['Ventana de agrupación de fallas (minutos)', metadata.grouping_window_minutes],
  ];
  if (metadata.minimum_duration_filter.active) {
    rows.push([
      'Filtro de duración mínima',
      `Activo (${metadata.minimum_duration_filter.threshold_minutes} minutos)`,
    ]);
  }
  rows.push(
    ['Cobertura de datos Falcon (%)', coverage.falcon.percent ?? NOT_AVAILABLE],
    ['Dispositivos Falcon de la cobertura', coverage.falcon.devices],
    ['Cobertura de datos SMAC (%)', coverage.smac.percent ?? NOT_AVAILABLE],
    ['Dispositivos SMAC de la cobertura', coverage.smac.devices],
    ['Definición de cobertura de datos', coverage.definition],
    ['Definición de fila', metadata.row_definition.text],
    ['Alcance', metadata.scope_note],
  );
  return rows;
}

/** Header block (metadataRows) followed by the indicators (F-68 to F-70): label and value pairs. */
export function summaryRows(report: HistoryReport): Array<[string, CellValue]> {
  const { indicators } = report;
  const rows = metadataRows(report.metadata);
  rows.push(
    ['Total de fallas', indicators.total_faults],
    [
      'Duración promedio (segundos)',
      indicators.duration.average_seconds ?? NOT_AVAILABLE,
    ],
    [
      'Duración máxima (segundos)',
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
  const context: FaultRowContext = { periodFrom: report.metadata.period.from };
  return {
    name: 'Fallas',
    headers: FAULT_COLUMNS.map((column) => column.header),
    rows: faults.map((fault) =>
      FAULT_COLUMNS.map((column) => column.value(fault, context)),
    ),
  };
}

/** The XLSX-only breakdowns, in the order and with the counts of the indicators (F-68, F-70). */
export function breakdownTables(report: HistoryReport): ReportTable[] {
  const { indicators } = report;
  return [
    {
      name: 'Por subestación',
      headers: [
        'ID de subestación',
        'Código de subestación',
        'Subestación',
        'Fallas',
      ],
      rows: indicators.by_substation.map((item) => [
        item.substation_id,
        item.substation_code,
        item.substation_name,
        item.fault_count,
      ]),
    },
    {
      name: 'Por circuito',
      headers: [
        'ID de circuito',
        'Circuito',
        'ID de subestación',
        'Subestación',
        'Fallas',
      ],
      rows: indicators.by_circuit.map((item) => [
        item.circuit_id,
        item.circuit_name,
        item.substation_id,
        item.substation_name,
        item.fault_count,
      ]),
    },
    {
      name: 'Ranking de nodos',
      headers: [
        'Posición',
        'Nodo',
        'ID de circuito',
        'Circuito',
        'Subestación',
        'Fallas',
      ],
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

/** Download name: colbits-historico-<from>-<to>.<extension>, Bogotá dates (ASCII only). */
export function reportFileName(
  report: Pick<HistoryReport, 'metadata'>,
  extension: string,
): string {
  const { from, to } = report.metadata.period;
  return `colbits-historico-${from.slice(0, 10)}-${to.slice(0, 10)}.${extension}`;
}
