import { strFromU8, unzipSync } from 'fflate';
import type { LongestFaultDto } from '../dto/fault-indicators.dto';
import {
  dataCoverageDefinition,
  type HistoryReport,
  type HistoryReportMetadata,
  REPORT_ROW_DEFINITION,
  REPORT_SCOPE_NOTE,
} from './history-report.service';
import {
  type CellValue,
  breakdownTables,
  faultTable,
  reportFileName,
  summaryRows,
} from './report-columns';
import { CSV_CONTENT_TYPE, reportCsv } from './report-csv';
import { cleanText, csvText } from './report-text';
import {
  XLSX_CONTENT_TYPE,
  XLSX_MAX_CELL_TEXT,
  XLSX_MAX_ROWS,
  columnName,
  reportXlsx,
  worksheetXml,
} from './report-xlsx';

const HOSTILE_CIRCUIT = '=HYPERLINK("http://x","click")';
const HOSTILE_SUBSTATION = 'S/E Ñuñoa "Centro", <norte> & sur';

const METADATA: HistoryReportMetadata = {
  requested_by: 'Ana María Pérez',
  generated_at: '2026-12-09T10:00:00.000-05:00',
  timezone: 'America/Bogota',
  period: {
    from: '2025-04-01T00:00:00.000-05:00',
    to: '2025-04-02T00:00:00.000-05:00',
  },
  filter: { type: 'circuit', id: '3', name: 'CTO 1' },
  grouping_window_minutes: 5,
  minimum_duration_filter: { active: false, threshold_minutes: 1 },
  data_coverage: {
    falcon: {
      percent: 66.7,
      devices: 3,
      expected_seconds: 3 * 86_400,
      missing_seconds: 86_400,
    },
    smac: {
      percent: 87.5,
      devices: 1,
      expected_seconds: 86_400,
      missing_seconds: 10_800,
    },
    definition: dataCoverageDefinition(9, 3),
  },
  row_definition: { text: REPORT_ROW_DEFINITION },
  scope_note: REPORT_SCOPE_NOTE,
};

function fault(overrides: Partial<LongestFaultDto> = {}): LongestFaultDto {
  return {
    id: '5:2025-04-01T15:00:00.000Z',
    node: '0000200001',
    circuit_id: 3,
    circuit_name: 'CTO 1',
    substation_id: 2,
    substation_name: 'S/E NORTE 2',
    fuses_set_id: 5,
    branch: null,
    classification: 'BIPHASIC',
    phases: ['R', 'S'],
    state: 'RESOLVED',
    started_at: '2025-04-01T15:00:00.000Z',
    ended_at: '2025-04-01T15:30:00.000Z',
    duration_seconds: 1800,
    ...overrides,
  };
}

const RESOLVED = fault();
const OPEN_HOSTILE = fault({
  id: '6:2025-04-01T13:00:00.000Z',
  node: '0000100002',
  circuit_id: 2,
  circuit_name: HOSTILE_CIRCUIT,
  substation_id: 1,
  substation_name: HOSTILE_SUBSTATION,
  fuses_set_id: 6,
  branch: 'A\nB',
  classification: null,
  phases: null,
  state: 'OPEN',
  started_at: '2025-04-01T13:00:00.000Z',
  ended_at: null,
  duration_seconds: 600,
});

function report(
  faults: LongestFaultDto[] = [RESOLVED, OPEN_HOSTILE],
  metadata: Partial<HistoryReportMetadata> = {},
): HistoryReport {
  const durations = faults.map((item) => item.duration_seconds);
  return {
    metadata: { ...METADATA, ...metadata },
    indicators: {
      generated_at: '2026-12-09T15:00:00.000Z',
      period: { from: '2025-04-01T05:00:00.000Z', to: '2025-04-02T05:00:00.000Z' },
      minimum_duration_filter: {
        active: false,
        threshold_minutes: 1,
        threshold_seconds: 60,
      },
      total_faults: faults.length,
      duration:
        faults.length === 0
          ? { average_seconds: null, max_seconds: null }
          : {
              average_seconds:
                durations.reduce((sum, value) => sum + value, 0) / faults.length,
              max_seconds: Math.max(...durations),
            },
      by_substation: [
        {
          substation_id: 1,
          substation_code: 'SUB-N-01',
          substation_name: HOSTILE_SUBSTATION,
          fault_count: 1,
        },
      ],
      by_circuit: [
        {
          circuit_id: 2,
          circuit_name: HOSTILE_CIRCUIT,
          substation_id: 1,
          substation_name: HOSTILE_SUBSTATION,
          fault_count: 1,
        },
      ],
      node_ranking: [
        {
          node: '0000100002',
          circuit_id: 2,
          circuit_name: HOSTILE_CIRCUIT,
          substation_id: 1,
          substation_name: HOSTILE_SUBSTATION,
          fault_count: 1,
        },
      ],
      longest_faults: faults,
    },
  };
}

function manyFaults(count: number): LongestFaultDto[] {
  return Array.from({ length: count }, (_, index) => {
    const started = new Date(Date.UTC(2025, 3, 1, 5) + index * 60_000).toISOString();
    return fault({ id: `5:${started}`, started_at: started, ended_at: null });
  });
}

/** RFC 4180 lines without line breaks inside fields (cleanText removes them). */
function parseCsv(text: string): string[][] {
  return text
    .replace(/^﻿/, '')
    .split('\r\n')
    .slice(0, -1)
    .map((line) =>
      line === ''
        ? []
        : [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(
            (match) => (match[1] ?? match[2]).replaceAll('""', '"'),
          ),
    );
}

/** The CSV text of a value, as the writer must produce it. */
function asCsv(value: CellValue): string {
  if (value === null) return '';
  return typeof value === 'number' ? String(value) : csvText(value);
}

function unzip(bytes: Uint8Array): Record<string, string> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]),
  );
}

/** Checks tag balance, and that text and attributes hold no raw < > or bare &. */
function expectWellFormed(xml: string): void {
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  expect(xml.startsWith(declaration)).toBe(true);
  const body = xml.slice(declaration.length);
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<>]*")*)\s*(\/?)>/g;
  const stack: string[] = [];
  let last = 0;
  for (const match of body.matchAll(tag)) {
    const text = body.slice(last, match.index);
    expect(text).not.toMatch(/[<>]|&(?!(?:amp|lt|gt|quot|apos);)/);
    expect(match[3]).not.toMatch(/&(?!(?:amp|lt|gt|quot|apos);)/);
    last = (match.index as number) + match[0].length;
    const [, closing, name, , selfClosing] = match;
    if (closing) expect(stack.pop()).toBe(name);
    else if (!selfClosing) stack.push(name);
  }
  expect(body.slice(last)).toBe('');
  expect(stack).toEqual([]);
}

function unescapeXml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

interface SheetCell {
  value: CellValue;
  text: boolean;
}

function readSheet(xml: string, columns: number): SheetCell[][] {
  const rows: SheetCell[][] = [];
  const cell =
    /<c r="([A-Z]+)(\d+)"( t="inlineStr")?(?: s="\d+")?>(?:<v>([^<]*)<\/v>|<is><t xml:space="preserve">([^<]*)<\/t><\/is>)<\/c>/g;
  for (const row of xml.matchAll(/<row r="(\d+)">(.*?)<\/row>/g)) {
    const values: SheetCell[] = Array.from({ length: columns }, () => ({
      value: null,
      text: false,
    }));
    for (const match of row[2].matchAll(cell)) {
      expect(match[2]).toBe(row[1]);
      const column = match[1].split('').reduce(
        (total, letter) => total * 26 + letter.charCodeAt(0) - 64,
        0,
      );
      values[column - 1] = match[3]
        ? { value: unescapeXml(match[5]), text: true }
        : { value: Number(match[4]), text: false };
    }
    rows.push(values);
  }
  return rows;
}

/** The XLSX cell of a value, as the writer must produce it. */
function asXlsx(value: CellValue): SheetCell {
  if (value === null) return { value: null, text: false };
  return typeof value === 'number'
    ? { value, text: false }
    : { value: cleanText(value), text: true };
}

describe('report columns (SCRUM-327 · F-76, F-78)', () => {
  it('lists the header fields and indicators, in Bogotá time', () => {
    expect(summaryRows(report())).toEqual([
      ['Reporte', 'Reporte histórico de fallas Colbits'],
      ['Solicitado por', 'Ana María Pérez'],
      ['Generado el (America/Bogota)', '2026-12-09 10:00:00'],
      ['Periodo desde (America/Bogota)', '2025-04-01 00:00:00'],
      ['Periodo hasta (America/Bogota)', '2025-04-02 00:00:00'],
      ['Filtro de alcance', 'Circuito: CTO 1 (3)'],
      ['Ventana de agrupación de fallas (minutos)', 5],
      ['Cobertura de datos Falcon (%)', 66.7],
      ['Dispositivos Falcon de la cobertura', 3],
      ['Cobertura de datos SMAC (%)', 87.5],
      ['Dispositivos SMAC de la cobertura', 1],
      ['Definición de cobertura de datos', dataCoverageDefinition(9, 3)],
      ['Definición de fila', REPORT_ROW_DEFINITION],
      ['Alcance', REPORT_SCOPE_NOTE],
      ['Total de fallas', 2],
      ['Duración promedio (segundos)', 1200],
      ['Duración máxima (segundos)', 1800],
    ]);
    expect(dataCoverageDefinition(9, 3)).not.toMatch(/provisional/i);
    expect(dataCoverageDefinition(9, 3)).toContain('Falcon 9 h, SMAC 3 h');
    expect(REPORT_ROW_DEFINITION).not.toMatch(/provisional/i);
  });

  it('declares the minimum-duration filter active, with its threshold, only when it is active (F-54)', () => {
    const active = summaryRows(
      report(undefined, {
        minimum_duration_filter: { active: true, threshold_minutes: 2.5 },
      }),
    );
    expect(active).toContainEqual(['Filtro de duración mínima', 'Activo (2.5 minutos)']);
    expect(summaryRows(report()).map(([label]) => label)).not.toContain(
      'Filtro de duración mínima',
    );
  });

  it.each([
    [null, 'Todos los elementos autorizados'],
    [{ type: 'node', id: '0000100001', name: '0000100001' }, 'Nodo: 0000100001'],
    [{ type: 'zone', id: '1', name: 'North Ring 01' }, 'Zona: North Ring 01 (1)'],
  ] as const)('describes the filter %j', (filter, expected) => {
    expect(summaryRows(report(undefined, { filter }))).toContainEqual([
      'Filtro de alcance',
      expected,
    ]);
  });

  it('shows N/D for missing coverage and durations', () => {
    const rows = summaryRows(
      report([], {
        data_coverage: {
          ...METADATA.data_coverage,
          falcon: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
          smac: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
        },
      }),
    );
    expect(rows).toContainEqual(['Cobertura de datos Falcon (%)', 'N/D']);
    expect(rows).toContainEqual(['Cobertura de datos SMAC (%)', 'N/D']);
    expect(rows).toContainEqual(['Duración promedio (segundos)', 'N/D']);
    expect(rows).toContainEqual(['Duración máxima (segundos)', 'N/D']);
    expect(rows).toContainEqual(['Total de fallas', 0]);
  });

  it('lists every fault oldest first with typed values and Bogotá times', () => {
    const table = faultTable(report());
    expect(table.headers).toEqual([
      'ID de falla',
      'ID de subestación',
      'Subestación',
      'ID de circuito',
      'Circuito',
      'Nodo',
      'ID de juego de fusibles',
      'Ramal',
      'Clasificación',
      'Fases',
      'Estado',
      'Inicio (America/Bogota)',
      'Inició antes del periodo',
      'Fin (America/Bogota)',
      'Duración (segundos)',
    ]);
    expect(table.rows).toEqual([
      [
        '6:2025-04-01T13:00:00.000Z',
        1,
        HOSTILE_SUBSTATION,
        2,
        HOSTILE_CIRCUIT,
        '0000100002',
        6,
        'A\nB',
        null,
        null,
        'Abierta',
        '2025-04-01 08:00:00',
        'No',
        null,
        600,
      ],
      [
        '5:2025-04-01T15:00:00.000Z',
        2,
        'S/E NORTE 2',
        3,
        'CTO 1',
        '0000200001',
        5,
        null,
        'Bifásica',
        'R+S',
        'Resuelta',
        '2025-04-01 10:00:00',
        'No',
        '2025-04-01 10:30:00',
        1800,
      ],
    ]);
  });

  it('says whether each fault started before the period (DEC-EXP §2)', () => {
    // The period starts 2025-04-01 00:00 Bogotá = 05:00 UTC
    const table = faultTable(
      report([
        fault({ id: 'before', started_at: '2025-04-01T04:59:59.999Z' }),
        fault({ id: 'at-start', started_at: '2025-04-01T05:00:00.000Z' }),
      ]),
    );
    const column = table.headers.indexOf('Inició antes del periodo');
    expect(table.rows.map((row) => [row[0], row[column]])).toEqual([
      ['before', 'Sí'],
      ['at-start', 'No'],
    ]);
  });

  it('names the file after the Bogotá dates of the period', () => {
    expect(reportFileName(report(), 'csv')).toBe(
      'colbits-historico-2025-04-01-2025-04-02.csv',
    );
  });
});

describe('reportCsv (SCRUM-327 · F-76, F-78)', () => {
  it('writes a UTF-8 BOM, CRLF lines, quoted text and unquoted numbers', () => {
    const csv = reportCsv(report());
    expect(CSV_CONTENT_TYPE).toBe('text/csv; charset=utf-8');
    expect(csv.startsWith('﻿"Reporte","Reporte histórico de fallas Colbits"\r\n')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(csv).toContain('\r\n"Solicitado por","Ana María Pérez"\r\n');
    expect(csv).toContain('\r\n"Cobertura de datos Falcon (%)",66.7\r\n"Dispositivos Falcon de la cobertura",3\r\n' +
        '"Cobertura de datos SMAC (%)",87.5\r\n');
    expect(csv).toContain('\r\n"Total de fallas",2\r\n');
    expect(csv).toContain(
      '\r\n"5:2025-04-01T15:00:00.000Z",2,"S/E NORTE 2",3,"CTO 1","0000200001",5,,"Bifásica","R+S","Resuelta","2025-04-01 10:00:00","No","2025-04-01 10:30:00",1800\r\n',
    );
  });

  it('escapes quotes, neutralises formulas and line breaks of hostile text', () => {
    const csv = reportCsv(report());
    expect(csv).toContain(
      `"S/E Ñuñoa ""Centro"", <norte> & sur",2,"'=HYPERLINK(""http://x"",""click"")","0000100002",6,"A B",,,"Abierta"`,
    );
  });

  it('is the header block, an empty line and the fault table, cell by cell', () => {
    const data = report();
    const lines = parseCsv(reportCsv(data));
    const summary = summaryRows(data);
    const table = faultTable(data);

    expect(lines.slice(0, summary.length)).toEqual(
      summary.map((row) => row.map(asCsv)),
    );
    expect(lines[summary.length]).toEqual([]);
    expect(lines.slice(summary.length + 1)).toEqual([
      table.headers,
      ...table.rows.map((row) => row.map(asCsv)),
    ]);
  });

  it('writes the minimum-duration line only when the filter is active', () => {
    expect(reportCsv(report())).not.toContain('Filtro de duración mínima');
    expect(
      reportCsv(
        report(undefined, {
          minimum_duration_filter: { active: true, threshold_minutes: 1 },
        }),
      ),
    ).toContain('\r\n"Filtro de duración mínima","Activo (1 minutos)"\r\n');
  });

  it('writes every fault, without limit', () => {
    const lines = parseCsv(reportCsv(report(manyFaults(2500))));
    expect(lines.length - summaryRows(report(manyFaults(2500))).length - 2).toBe(2500);
  });

  it('still writes the header and the column names without faults', () => {
    const lines = parseCsv(reportCsv(report([])));
    expect(lines.at(-1)).toEqual(faultTable(report([])).headers);
  });
});

describe('reportXlsx (SCRUM-327 · F-76, F-78)', () => {
  const SHEETS = ['Reporte', 'Fallas', 'Por subestación', 'Por circuito', 'Ranking de nodos'];

  it('is a workbook with the five sheets, every part well-formed XML', () => {
    const files = unzip(reportXlsx(report()));
    expect(XLSX_CONTENT_TYPE).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/worksheets/sheet5.xml',
    ]);
    for (const xml of Object.values(files)) expectWellFormed(xml);
    expect(
      [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(SHEETS);
    for (let index = 1; index <= SHEETS.length; index += 1) {
      expect(files['[Content_Types].xml']).toContain(
        `PartName="/xl/worksheets/sheet${index}.xml"`,
      );
      expect(files['xl/_rels/workbook.xml.rels']).toContain(
        `Target="worksheets/sheet${index}.xml"`,
      );
      const sheet = files[`xl/worksheets/sheet${index}.xml`];
      expect(sheet).toContain('topLeftCell="A2"');
      expect(sheet).toContain('customWidth="1"');
    }
    expect(files['xl/styles.xml']).toContain('rgb="FF1B2A4A"');
    expect(files['xl/styles.xml']).toContain('wrapText="1"');
  });

  it('writes the same header fields and fault rows as the CSV, as typed cells', () => {
    const data = report();
    const files = unzip(reportXlsx(data));
    const summary = summaryRows(data);
    const table = faultTable(data);

    expect(readSheet(files['xl/worksheets/sheet1.xml'], 2)).toEqual([
      ['Campo', 'Valor'].map(asXlsx),
      ...summary.map((row) => row.map(asXlsx)),
    ]);
    expect(readSheet(files['xl/worksheets/sheet2.xml'], table.headers.length)).toEqual([
      table.headers.map(asXlsx),
      ...table.rows.map((row) => row.map(asXlsx)),
    ]);
    for (const [index, breakdown] of breakdownTables(data).entries()) {
      expect(
        readSheet(files[`xl/worksheets/sheet${index + 3}.xml`], breakdown.headers.length),
      ).toEqual([
        breakdown.headers.map(asXlsx),
        ...breakdown.rows.map((row) => row.map(asXlsx)),
      ]);
    }
  });

  it('keeps leading zeros, accents and special characters, never as formulas', () => {
    const sheet = unzip(reportXlsx(report()))['xl/worksheets/sheet2.xml'];
    expect(sheet).toContain(
      '<c r="F2" t="inlineStr"><is><t xml:space="preserve">0000100002</t></is></c>',
    );
    expect(sheet).toContain(
      '<t xml:space="preserve">S/E Ñuñoa &quot;Centro&quot;, &lt;norte&gt; &amp; sur</t>',
    );
    expect(sheet).toContain(
      '<t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;,&quot;click&quot;)</t>',
    );
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('<c r="O3"><v>1800</v></c>');
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1">');
  });

  it('cleans control characters so the XML stays valid', () => {
    const data = report([fault({ circuit_name: 'bad\u0000\u0008￾name\ttab' })]);
    const sheet = unzip(reportXlsx(data))['xl/worksheets/sheet2.xml'];
    expectWellFormed(sheet);
    expect(sheet).toContain('<t xml:space="preserve">bad�name tab</t>');
  });

  it('writes every fault, without limit', () => {
    const sheet = unzip(reportXlsx(report(manyFaults(2500))))['xl/worksheets/sheet2.xml'];
    expect([...sheet.matchAll(/<row r=/g)]).toHaveLength(2501);
    expect(sheet).toContain('<row r="2501">');
  });

  it('gives the same bytes for the same report', () => {
    expect(Buffer.from(reportXlsx(report())).equals(Buffer.from(reportXlsx(report())))).toBe(
      true,
    );
  });

  it('refuses to cut a cell or a sheet beyond the XLSX limits', () => {
    const name = 'Faults';
    expect(() =>
      worksheetXml({ name, headers: ['x'], rows: [['a'.repeat(XLSX_MAX_CELL_TEXT)]] }),
    ).not.toThrow();
    expect(() =>
      worksheetXml({ name, headers: ['x'], rows: [['a'.repeat(XLSX_MAX_CELL_TEXT + 1)]] }),
    ).toThrow(RangeError);
    expect(() =>
      worksheetXml({
        name,
        headers: ['x'],
        rows: Array.from({ length: XLSX_MAX_ROWS }, (): CellValue[] => []),
      }),
    ).toThrow(/more than the 1048576/);
    expect(() =>
      worksheetXml({ name, headers: ['x'], rows: [[Number.NaN]] }),
    ).toThrow(RangeError);
  });

  it.each([
    [0, 'A'],
    [13, 'N'],
    [25, 'Z'],
    [26, 'AA'],
    [701, 'ZZ'],
    [702, 'AAA'],
  ])('names column %i %s', (index, name) => {
    expect(columnName(index)).toBe(name);
  });
});
