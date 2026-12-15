import { strToU8, zipSync } from 'fflate';
import type { HistoryReport } from './history-report.service';
import {
  type CellValue,
  type ReportTable,
  breakdownTables,
  faultTable,
  summaryRows,
} from './report-columns';
import { cleanText } from './report-text';

/**
 * SCRUM-327 · F-76, F-78: XLSX export of a history report, a minimal SpreadsheetML (Office Open
 * XML) workbook zipped with fflate. Sheets: Reporte (header and indicators), Fallas (every fault,
 * same columns and rows as the CSV), Por subestación, Por circuito, Ranking de nodos.
 *
 * Cells are typed: numbers as numeric cells, text as inline strings (never formulas, so identifiers
 * such as 0000100001 keep their leading zeros and nothing is evaluated). Text is cleaned
 * (report-text.ts) and XML-escaped. Nothing is cut: a sheet or a cell beyond the Excel limits
 * throws instead of being truncated. The ZIP entries carry a fixed date, so the same report always
 * gives the same bytes.
 */

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Excel limits: rows per sheet and characters per cell. */
export const XLSX_MAX_ROWS = 1_048_576;
export const XLSX_MAX_CELL_TEXT = 32_767;

const ZIP_DATE = new Date(1980, 0, 1);
const XML_DECLARATION =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL_NS =
  'http://schemas.openxmlformats.org/package/2006/relationships';
const HEADER_STYLE = 1;

export function reportXlsx(report: HistoryReport): Uint8Array {
  return xlsxWorkbook([
    { name: 'Reporte', headers: ['Campo', 'Valor'], rows: summaryRows(report) },
    faultTable(report),
    ...breakdownTables(report),
  ]);
}

/**
 * Any list of tables as an XLSX workbook, one sheet per table in order (SPEC-CHAT DC-09: the one
 * way to write XLSX in the project; the chat's Falcons-by-node export uses it too).
 */
export function xlsxWorkbook(sheets: readonly ReportTable[]): Uint8Array {
  const files: Record<string, string> = {
    '[Content_Types].xml': contentTypesXml(sheets.length),
    '_rels/.rels': rootRelsXml(),
    'xl/workbook.xml': workbookXml(sheets),
    'xl/_rels/workbook.xml.rels': workbookRelsXml(sheets.length),
    'xl/styles.xml': stylesXml(),
  };
  sheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = worksheetXml(sheet);
  });

  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, xml]) => [path, strToU8(xml)]),
    ),
    { level: 6, mtime: ZIP_DATE },
  );
}

export function worksheetXml(sheet: ReportTable): string {
  const rowCount = sheet.rows.length + 1;
  if (rowCount > XLSX_MAX_ROWS) {
    throw new RangeError(
      `Sheet "${sheet.name}" has ${rowCount} rows, more than the ${XLSX_MAX_ROWS} an XLSX sheet can hold`,
    );
  }

  const rows = [
    rowXml(1, sheet.headers, HEADER_STYLE),
    ...sheet.rows.map((values, index) => rowXml(index + 2, values)),
  ];
  return (
    `${XML_DECLARATION}<worksheet xmlns="${MAIN_NS}">` +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    columnWidthsXml(sheet) +
    `<sheetData>${rows.join('')}</sheetData></worksheet>`
  );
}

/** Keep identifiers and headers readable, while wrapping long metadata at a bounded width. */
function columnWidthsXml(sheet: ReportTable): string {
  const widths = sheet.headers.map((header) => header.length);
  for (const row of sheet.rows) {
    row.forEach((value, index) => {
      if (value !== null && index < widths.length) {
        widths[index] = Math.max(widths[index], String(value).length);
      }
    });
  }
  const columns = widths.map((width, index) => {
    const column = index + 1;
    return `<col min="${column}" max="${column}" width="${Math.min(64, Math.max(12, width + 3))}" customWidth="1"/>`;
  });
  return `<cols>${columns.join('')}</cols>`;
}

function rowXml(
  rowNumber: number,
  values: readonly CellValue[],
  style?: number,
): string {
  const cells = values
    .map((value, index) => cellXml(`${columnName(index)}${rowNumber}`, value, style))
    .join('');
  return `<row r="${rowNumber}">${cells}</row>`;
}

function cellXml(reference: string, value: CellValue, style?: number): string {
  const styleAttribute = style === undefined ? '' : ` s="${style}"`;
  if (value === null) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Cell ${reference} is not a finite number`);
    }
    return `<c r="${reference}"${styleAttribute}><v>${value}</v></c>`;
  }

  const text = cleanText(value);
  if (text.length > XLSX_MAX_CELL_TEXT) {
    throw new RangeError(
      `Cell ${reference} has ${text.length} characters, more than the ${XLSX_MAX_CELL_TEXT} an XLSX cell can hold`,
    );
  }
  return (
    `<c r="${reference}" t="inlineStr"${styleAttribute}>` +
    `<is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`
  );
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = '';
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    name = String.fromCodePoint(65 + ((rest - 1) % 26)) + name;
  }
  return name;
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function contentTypesXml(sheetCount: number): string {
  const sheets = Array.from(
    { length: sheetCount },
    (_, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('');
  return (
    `${XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    `${sheets}</Types>`
  );
}

function rootRelsXml(): string {
  return (
    `${XML_DECLARATION}<Relationships xmlns="${PACKAGE_REL_NS}">` +
    `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>'
  );
}

function workbookXml(sheets: readonly ReportTable[]): string {
  const entries = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    )
    .join('');
  return (
    `${XML_DECLARATION}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<sheets>${entries}</sheets></workbook>`
  );
}

function workbookRelsXml(sheetCount: number): string {
  const sheets = Array.from(
    { length: sheetCount },
    (_, index) =>
      `<Relationship Id="rId${index + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
  ).join('');
  return (
    `${XML_DECLARATION}<Relationships xmlns="${PACKAGE_REL_NS}">${sheets}` +
    `<Relationship Id="rId${sheetCount + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>` +
    '</Relationships>'
  );
}

/** Two cell formats: 0 wrapped body, 1 navy headers with white text. */
function stylesXml(): string {
  return (
    `${XML_DECLARATION}<styleSheet xmlns="${MAIN_NS}">` +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1B2A4A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">' +
    '<alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}
