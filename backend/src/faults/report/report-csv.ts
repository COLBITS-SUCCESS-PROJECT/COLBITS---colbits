import type { HistoryReport } from './history-report.service';
import { type CellValue, faultTable, summaryRows } from './report-columns';
import { csvText } from './report-text';

/**
 * SCRUM-327 · F-76, F-78: CSV export of a history report (RFC 4180, UTF-8).
 * Layout: the header and indicators block (label, value), an empty line, then the fault table
 * (column headers and one row per fault, every fault, no limit).
 * A UTF-8 byte order mark lets spreadsheets detect the encoding (accented names); lines end in
 * CRLF; text is always quoted (quotes doubled, formula guard of report-text.ts); numbers are not.
 */

export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

const BYTE_ORDER_MARK = '﻿';
const LINE_END = '\r\n';

function csvCell(value: CellValue): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  return `"${csvText(value).replaceAll('"', '""')}"`;
}

function csvLine(values: readonly CellValue[]): string {
  return values.map(csvCell).join(',');
}

export function reportCsv(report: HistoryReport): string {
  const faults = faultTable(report);
  const lines = [
    ...summaryRows(report).map((row) => csvLine(row)),
    '',
    csvLine(faults.headers),
    ...faults.rows.map((row) => csvLine(row)),
  ];
  return `${BYTE_ORDER_MARK}${lines.join(LINE_END)}${LINE_END}`;
}
