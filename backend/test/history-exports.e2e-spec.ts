import { strFromU8, unzipSync } from 'fflate';
import request from 'supertest';
import { FaultsService } from '../src/faults/faults.service';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';
import {
  CIRCUIT_1,
  CIRCUIT_2,
  createHistoryReportFixture,
  NODE1_FULL_NAME,
  NODE_1,
  PASSWORD,
  removeHistoryReportFixture,
  SELECTION_NOT_FOUND,
  SET_A,
  SET_B,
  SET_C,
  UNKNOWN_CIRCUIT,
  USERS,
} from './support/history-report-fixture';

// SCRUM-327 · US25 (F-76, F-78, F-80): GET /faults/indicators/csv and /faults/indicators/xlsx
// through HTTP, as the frontend calls them (SCRUM-328: the deepest scope filter only, inclusive
// Bogotá days). Fixture and expected values: test/support/history-report-fixture.ts.

const LABEL = 'SCRUM-327 history exports';
const CSV_PATH = '/faults/indicators/csv';
const XLSX_PATH = '/faults/indicators/xlsx';
const CSV_TYPE = 'text/csv; charset=utf-8';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** The path check of the frontend adapter (reports.api.ts, reportPath). */
const FRONTEND_PATH = /^\/[a-zA-Z0-9_/-]+$/;

const CIRCUIT_1_COLUMNS = `1,"S/E NORTE 1",${CIRCUIT_1},"HRPE2E circuit 1","${NODE_1}"`;
const FAULT_A = `"${SET_A}:2025-04-01T15:00:00.000Z",${CIRCUIT_1_COLUMNS},${SET_A},"A","Bifásica","R+S","Resuelta","2025-04-01 10:00:00","No","2025-04-01 10:30:00",1800`;
const FAULT_A_R_ONLY = `"${SET_A}:2025-04-01T15:00:00.000Z",${CIRCUIT_1_COLUMNS},${SET_A},"A","Monofásica","R","Resuelta","2025-04-01 10:00:00","No","2025-04-01 10:20:00",1200`;
const FAULT_B = `"${SET_B}:2025-04-01T19:00:00.000Z",${CIRCUIT_1_COLUMNS},${SET_B},"B","Monofásica","T","Resuelta","2025-04-01 14:00:00","No","2025-04-01 14:10:00",600`;
const FAULT_HEADER =
  '"ID de falla","ID de subestación","Subestación","ID de circuito","Circuito","Nodo","ID de juego de fusibles","Ramal",' +
  '"Clasificación","Fases","Estado","Inicio (America/Bogota)","Inició antes del periodo","Fin (America/Bogota)","Duración (segundos)"';

type UserKey = keyof typeof USERS;

/** The query string of the frontend (indicatorsQueryString) for 2025-04-01. */
function exportQuery(params: Array<[string, string]> = []): string {
  return new URLSearchParams([
    ['from', '2025-04-01T00:00:00-05:00'],
    ['to', '2025-04-01T23:59:59.999-05:00'],
    ...params,
  ]).toString();
}

/** Supertest body parser that keeps the raw bytes (the response is a Node stream). */
function binary(
  response: request.Response,
  callback: (error: Error | null, body: Buffer) => void,
): void {
  const stream = response as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  stream.on('end', () => callback(null, Buffer.concat(chunks)));
}

/** The lines of a CSV body, BOM and CRLF checked. */
function csvLines(body: Buffer): string[] {
  expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  const text = body.subarray(3).toString('utf8');
  expect(text.endsWith('\r\n')).toBe(true);
  return text.slice(0, -2).split('\r\n');
}

/** The fault table of a CSV: the lines after its column names. */
function faultLines(lines: string[]): string[] {
  const header = lines.indexOf(FAULT_HEADER);
  expect(header).toBeGreaterThan(0);
  expect(lines[header - 1]).toBe('');
  return lines.slice(header + 1);
}

describe('History exports (SCRUM-327 · GET /faults/indicators/csv|xlsx)', () => {
  let started: IsolatedApp | undefined;
  const tokens: Partial<Record<UserKey, string>> = {};

  const server = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app.getHttpServer();
  };

  const download = (path: string, user: UserKey, params?: Array<[string, string]>) =>
    request(server())
      .get(`${path}?${exportQuery(params)}`)
      .set('Authorization', `Bearer ${tokens[user] as string}`)
      .buffer(true)
      .parse(binary);

  const csvOf = async (user: UserKey, params?: Array<[string, string]>) => {
    const response = await download(CSV_PATH, user, params).expect(200);
    return csvLines(response.body as Buffer);
  };

  const xlsxOf = async (user: UserKey, params?: Array<[string, string]>) => {
    const response = await download(XLSX_PATH, user, params).expect(200);
    return Object.fromEntries(
      Object.entries(unzipSync(new Uint8Array(response.body as Buffer))).map(
        ([path, data]) => [path, strFromU8(data)],
      ),
    );
  };

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, {
      remove: removeHistoryReportFixture,
      create: createHistoryReportFixture,
    });
    for (const user of ['admin', 'node1', 'circuit1', 'deviceFuse', 'noScope'] as const) {
      const login = await request(server())
        .post('/auth/login')
        .send({ username: USERS[user], password: PASSWORD })
        .expect(200);
      tokens[user] = login.body.access_token as string;
    }
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, removeHistoryReportFixture);
  });

  it('serves paths the frontend accepts, with the exact content types, as uncached attachments', async () => {
    expect(CSV_PATH).toMatch(FRONTEND_PATH);
    expect(XLSX_PATH).toMatch(FRONTEND_PATH);

    for (const [path, type, extension] of [
      [CSV_PATH, CSV_TYPE, 'csv'],
      [XLSX_PATH, XLSX_TYPE, 'xlsx'],
    ] as const) {
      const response = await download(path, 'node1').expect(200);
      expect(response.headers['content-type']).toBe(type);
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="colbits-historico-2025-04-01-2025-04-01.${extension}"`,
      );
      expect(response.headers['cache-control']).toBe('no-store');
      expect((response.body as Buffer).length).toBeGreaterThan(0);
    }
  });

  it('writes the header, the indicators and every fault of a node-level user in the CSV', async () => {
    const lines = await csvOf('node1');

    expect(lines).toEqual(
      expect.arrayContaining([
        '"Reporte","Reporte histórico de fallas Colbits"',
        `"Solicitado por","${NODE1_FULL_NAME}"`,
        '"Periodo desde (America/Bogota)","2025-04-01 00:00:00"',
        '"Periodo hasta (America/Bogota)","2025-04-01 23:59:59"',
        '"Filtro de alcance","Todos los elementos autorizados"',
        `"Ventana de agrupación de fallas (minutos)",${started?.app.get(FaultsService).getGroupingWindowMinutes()}`,
        '"Cobertura de datos Falcon (%)",76.5',
        '"Dispositivos Falcon de la cobertura",3',
        '"Cobertura de datos SMAC (%)",50',
        '"Dispositivos SMAC de la cobertura",1',
        '"Total de fallas",2',
        '"Duración promedio (segundos)",1200',
        '"Duración máxima (segundos)",1800',
      ]),
    );
    expect(lines.some((line) => line.startsWith('"Definición de cobertura de datos","Porcentaje del tiempo con datos'))).toBe(true);
    expect(lines.some((line) => line.startsWith('"Definición de fila","Una fila por falla'))).toBe(true);
    expect(lines.some((line) => line.startsWith('"Filtro de duración mínima'))).toBe(false);
    expect(faultLines(lines)).toEqual([FAULT_A, FAULT_B]);
  });

  it('declares the minimum-duration filter active, with its threshold, in both files (F-54)', async () => {
    const threshold = started?.app.get(FaultsService).getMinDurationMinutes();
    const active = `Activo (${threshold} minutos)`;
    const lines = await csvOf('node1', [['min_duration_filter', 'true']]);
    expect(lines).toContain(`"Filtro de duración mínima","${active}"`);
    expect(faultLines(lines)).toEqual([FAULT_A, FAULT_B]);

    const reportSheet = (await xlsxOf('node1', [['min_duration_filter', 'true']]))[
      'xl/worksheets/sheet1.xml'
    ];
    expect(reportSheet).toMatch(
      new RegExp(
        '<t xml:space="preserve">Filtro de duración mínima</t></is></c>' +
          `<c r="B\\d+" t="inlineStr"><is><t xml:space="preserve">Activo \\(${threshold} minutos\\)</t>`,
      ),
    );
    expect((await xlsxOf('node1'))['xl/worksheets/sheet1.xml']).not.toContain(
      'Filtro de duración mínima',
    );
  });

  it('gives a single-fuse user only that fuse, in rows, totals and coverage (F-08, F-10)', async () => {
    const lines = await csvOf('deviceFuse');

    expect(lines).toEqual(
      expect.arrayContaining([
        '"Total de fallas",1',
        '"Cobertura de datos Falcon (%)",87.5',
        '"Dispositivos Falcon de la cobertura",1',
        '"Cobertura de datos SMAC (%)","N/D"',
        '"Dispositivos SMAC de la cobertura",0',
      ]),
    );
    expect(faultLines(lines)).toEqual([FAULT_A_R_ONLY]);

    const sheets = await xlsxOf('deviceFuse');
    expect([...sheets['xl/worksheets/sheet2.xml'].matchAll(/<row r=/g)]).toHaveLength(2);
    expect(sheets['xl/worksheets/sheet2.xml']).not.toContain(`${SET_B}:`);
  });

  it('names an authorized filter in the header', async () => {
    const lines = await csvOf('circuit1', [['circuit_id', String(CIRCUIT_1)]]);
    expect(lines).toContain(`"Filtro de alcance","Circuito: HRPE2E circuit 1 (${CIRCUIT_1})"`);
    expect(faultLines(lines)).toEqual([FAULT_A, FAULT_B]);
  });

  it('gives a circuit-1 user no record or metric of circuit 2 in either file (F-80)', async () => {
    const admin = await csvOf('admin');
    expect(admin.some((line) => line.startsWith(`"${SET_C}:`))).toBe(true);

    const lines = await csvOf('circuit1');
    expect(lines).toContain('"Total de fallas",2');
    expect(faultLines(lines)).toEqual([FAULT_A, FAULT_B]);
    expect(lines.join('\n')).not.toContain('HRPE2E circuit 2');

    const workbook = Object.values(await xlsxOf('circuit1')).join('\n');
    expect(workbook).not.toContain('HRPE2E circuit 2');
    expect(workbook).not.toContain(`${SET_C}:`);
  });

  it('repeats the same files for a past period, apart from the generation time (F-79)', async () => {
    const generated = (line: string) => line.startsWith('"Generado el');
    const [first, second] = [await csvOf('node1'), await csvOf('node1')];
    expect(second.filter((line) => !generated(line))).toEqual(first.filter((line) => !generated(line)));

    const withoutGeneratedRow = (parts: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(parts).map(([path, xml]) => [
          path,
          xml.replaceAll(/<row r="\d+">(?:(?!<\/row>).)*Generado el(?:(?!<\/row>).)*<\/row>/g, ''),
        ]),
      );
    const [book1, book2] = [await xlsxOf('node1'), await xlsxOf('node1')];
    expect(book1['xl/worksheets/sheet1.xml']).toContain('Generado el');
    expect(withoutGeneratedRow(book2)).toEqual(withoutGeneratedRow(book1));
  });

  it('gives an empty scope a complete file without faults and N/D coverage', async () => {
    const lines = await csvOf('noScope');
    expect(lines).toEqual(
      expect.arrayContaining([
        '"Total de fallas",0',
        '"Cobertura de datos Falcon (%)","N/D"',
        '"Cobertura de datos SMAC (%)","N/D"',
      ]),
    );
    expect(faultLines(lines)).toEqual([]);
  });

  it('writes the same data as a typed XLSX workbook', async () => {
    const sheets = await xlsxOf('node1');

    expect(
      [...sheets['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]),
    ).toEqual(['Reporte', 'Fallas', 'Por subestación', 'Por circuito', 'Ranking de nodos']);
    expect(sheets['xl/worksheets/sheet1.xml']).toContain(
      `<t xml:space="preserve">${NODE1_FULL_NAME}</t>`,
    );
    const faults = sheets['xl/worksheets/sheet2.xml'];
    expect([...faults.matchAll(/<row r=/g)]).toHaveLength(3);
    expect(faults).toContain(
      `<c r="A2" t="inlineStr"><is><t xml:space="preserve">${SET_A}:2025-04-01T15:00:00.000Z</t></is></c>`,
    );
    expect(faults).toContain(`<c r="D2"><v>${CIRCUIT_1}</v></c>`);
    expect(faults).toContain('<c r="O2"><v>1800</v></c>');
    expect(faults).toContain('<c r="O3"><v>600</v></c>');
    expect(sheets['xl/worksheets/sheet4.xml']).toContain(`<c r="A2"><v>${CIRCUIT_1}</v></c>`);
    expect(sheets['xl/worksheets/sheet4.xml']).toContain('<c r="E2"><v>2</v></c>');
  });

  it.each([CSV_PATH, XLSX_PATH])('%s rejects a request without a token with 401', async (path) => {
    await request(server()).get(`${path}?${exportQuery()}`).expect(401);
  });

  it.each([
    ['an inverted range', '?from=2025-04-02T00:00:00-05:00&to=2025-04-01T00:00:00-05:00', 'from must be earlier'],
    ['two scope filters', `?${exportQuery([['circuit_id', String(CIRCUIT_1)], ['node_id', NODE_1]])}`, 'Select at most one of'],
    ['a repeated parameter', `?${exportQuery([['circuit_id', '1'], ['circuit_id', '2']])}`, 'circuit_id must be a single value'],
    ['an invalid id', `?${exportQuery([['circuit_id', 'abc']])}`, 'circuit_id must be a positive integer'],
    ['367 inclusive days', '?from=2024-03-31T00:00:00-05:00&to=2025-04-01T23:59:59.999-05:00', 'must not exceed 366 days'],
  ])('answers %s with a JSON 400', async (_label, query, message) => {
    for (const path of [CSV_PATH, XLSX_PATH]) {
      const response = await request(server())
        .get(`${path}${query}`)
        .set('Authorization', `Bearer ${tokens.admin as string}`)
        .expect(400);
      expect(response.headers['content-type']).toMatch(/^application\/json/);
      expect(JSON.stringify(response.body)).toContain(message);
    }
  });

  it('accepts the longest frontend period, 366 inclusive days, while GET /faults/indicators keeps no limit', async () => {
    const year = new URLSearchParams([
      ['from', '2024-04-01T00:00:00-05:00'],
      ['to', '2025-04-01T23:59:59.999-05:00'],
    ]).toString();
    const csv = await request(server())
      .get(`${CSV_PATH}?${year}`)
      .set('Authorization', `Bearer ${tokens.node1 as string}`)
      .buffer(true)
      .parse(binary)
      .expect(200);
    const lines = csvLines(csv.body as Buffer);
    expect(lines).toContain('"Periodo desde (America/Bogota)","2024-04-01 00:00:00"');
    expect(faultLines(lines)).toEqual([FAULT_A, FAULT_B]);
    await request(server())
      .get(`${XLSX_PATH}?${year}`)
      .set('Authorization', `Bearer ${tokens.node1 as string}`)
      .expect(200);

    const twoYears = await request(server())
      .get('/faults/indicators?from=2023-04-01T00:00:00-05:00&to=2025-04-01T23:59:59.999-05:00')
      .set('Authorization', `Bearer ${tokens.node1 as string}`)
      .expect(200);
    expect(twoYears.body.total_faults).toBe(2);
  });

  it('answers an unauthorized and an unknown filter with the same JSON 404, never naming it', async () => {
    const bodies: unknown[] = [];
    for (const [user, circuitId] of [
      ['circuit1', CIRCUIT_2],
      ['admin', UNKNOWN_CIRCUIT],
    ] as const) {
      for (const path of [CSV_PATH, XLSX_PATH]) {
        const response = await request(server())
          .get(`${path}?${exportQuery([['circuit_id', String(circuitId)]])}`)
          .set('Authorization', `Bearer ${tokens[user] as string}`)
          .expect(404);
        expect(response.headers['content-type']).toMatch(/^application\/json/);
        expect(JSON.stringify(response.body)).not.toContain('HRPE2E circuit');
        bodies.push(response.body);
      }
    }
    for (const body of bodies) {
      expect(body).toEqual({
        message: SELECTION_NOT_FOUND,
        error: 'Not Found',
        statusCode: 404,
      });
    }
  });
});
