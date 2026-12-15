import request from 'supertest';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';
import {
  CIRCUIT_1,
  CIRCUIT_2,
  createHistoryReportFixture,
  FROM,
  NODE1_FULL_NAME,
  NODE_1,
  NODE_2,
  PASSWORD,
  removeHistoryReportFixture,
  SELECTION_NOT_FOUND,
  TO,
  USERS,
} from './support/history-report-fixture';
import { pdfPageCount, pdfTextLines } from './support/pdf-text';

// SCRUM-329 · US26 (F-77, F-78, F-79, F-80): GET /faults/indicators/pdf through HTTP against a real
// PostgreSQL database. Fixture and expected values: test/support/history-report-fixture.ts
// (node 1 / circuit 1: fault A 10:00–10:30 R+S, fault B 14:00–14:10 T; node 2 / circuit 2: fault C).

const LABEL = 'SCRUM-329 history PDF';
const PATH = '/faults/indicators/pdf';

const RANGE = { from: FROM.toISOString(), to: TO.toISOString() };

function binary(
  res: request.Response,
  done: (error: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
}

/** Printed text, wrapping breaks as spaces. */
const printed = (pdf: Buffer): string =>
  pdfTextLines(pdf).join(' ').replace(/\s+/g, ' ');

describe('GET /faults/indicators/pdf (SCRUM-329 · F-77, F-78, F-79, F-80)', () => {
  let started: IsolatedApp | undefined;
  const tokens: Partial<Record<keyof typeof USERS, string>> = {};

  const server = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app.getHttpServer();
  };

  const token = async (user: keyof typeof USERS): Promise<string> => {
    if (!tokens[user]) {
      const login = await request(server())
        .post('/auth/login')
        .send({ username: USERS[user], password: PASSWORD })
        .expect(200);
      tokens[user] = login.body.access_token as string;
    }
    return tokens[user];
  };

  // The token is read before the request is created: supertest starts the server per request.
  const get = async (
    user: keyof typeof USERS,
    path: string,
    params: Record<string, string>,
  ) => {
    const bearer = await token(user);
    return request(server())
      .get(`${path}?${new URLSearchParams(params).toString()}`)
      .set('Authorization', `Bearer ${bearer}`);
  };

  const pdf = async (
    user: keyof typeof USERS,
    params: Record<string, string> = RANGE,
  ) => {
    const bearer = await token(user);
    return request(server())
      .get(`${PATH}?${new URLSearchParams(params).toString()}`)
      .set('Authorization', `Bearer ${bearer}`)
      .buffer(true)
      .parse(binary);
  };

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, {
      remove: removeHistoryReportFixture,
      create: createHistoryReportFixture,
    });
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, removeHistoryReportFixture);
  });

  it('answers 401 without a token', async () => {
    await request(server())
      .get(`${PATH}?${new URLSearchParams(RANGE).toString()}`)
      .expect(401);
  });

  it('downloads a PDF attachment that is never cached', async () => {
    const response = await pdf('node1');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="colbits-historico-2025-04-01-2025-04-02.pdf"',
    );
    const body = response.body as Buffer;
    expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdfPageCount(body)).toBeGreaterThan(0);
  });

  it('prints the header, indicators and charts of a node-level user, as GET /faults/indicators and GET /history give them', async () => {
    const text = printed((await pdf('node1')).body as Buffer);

    // Header (F-78).
    expect(text).toContain(`Solicitado por ${NODE1_FULL_NAME}`);
    expect(text).toContain('Periodo desde (America/Bogota) 2025-04-01 00:00:00');
    expect(text).toContain('Periodo hasta (America/Bogota) 2025-04-02 00:00:00');
    expect(text).toContain('Filtro de alcance Todos los elementos autorizados');
    // Coverage of node 1 (support/history-report-fixture.ts, DEC-EXP §1).
    expect(text).toContain('Cobertura de datos Falcon (%) 76.5');
    expect(text).toContain('Cobertura de datos SMAC (%) 50');
    // The header line of the filter is absent; the section rules still say "no aplicado".
    expect(text).not.toContain('Filtro de duración mínima Activo');

    // Indicators: faults A (30 min) and B (10 min).
    const indicators = (await get('node1', '/faults/indicators', RANGE))
      .body as {
      total_faults: number;
    };
    expect(indicators.total_faults).toBe(2);
    expect(text).toContain('Total de fallas 2');
    expect(text).toContain('Duración promedio 20 min');
    expect(text).toContain('Duración máxima 30 min');
    expect(text).toContain(`Top 1 de 1 nodos.`);
    expect(text).toContain(`${NODE_1} HRPE2E circuit 1`);

    // Charts: GET /history over [from, to + 1 ms).
    const history = (
      await get('node1', '/history', {
        from: RANGE.from,
        to: new Date(TO.getTime() + 1).toISOString(),
      })
    ).body as { totals: { fuse_faults: number; voltage_alarms: number } };
    expect(history.totals).toEqual({ fuse_faults: 2, voltage_alarms: 0 });
    expect(text).toContain('Aperturas de fusible (2)');
    expect(text).toContain('Ausencias de tensión (0)');
    expect(text).toContain('Monofásica 1 (50 %)');
    expect(text).toContain('Bifásica 1 (50 %)');
  });

  it('declares an active minimum-duration filter in the header and both section rules', async () => {
    const text = printed(
      (
        await pdf('node1', {
          ...RANGE,
          min_duration_filter: 'true',
          min_duration_minutes: '15',
        })
      ).body as Buffer,
    );

    expect(text).toContain('Filtro de duración mínima Activo (15 minutos)');
    expect(text.split('Filtro de duración mínima: aplicado.')).toHaveLength(3);
    // Fault B (10 min, single-phase) is filtered from the indicators and the charts, as on screen (F-54).
    expect(text).toContain('Total de fallas 1');
    expect(text).toContain('Aperturas de fusible (1)');
    expect(text).toContain('Bifásica 1 (100 %)');
    expect(text).not.toContain('Monofásica 1');
  });

  it('restricts a single-fuse user to that fuse (F-80, F-10)', async () => {
    const text = printed((await pdf('deviceFuse')).body as Buffer);

    expect(text).toContain('Total de fallas 1');
    expect(text).toContain('Aperturas de fusible (1)');
    expect(text).toContain('Monofásica 1 (100 %)');
    expect(text).not.toContain(NODE_2);
    expect(text).not.toContain('HRPE2E circuit 2');
  });

  it('gives a circuit-1 user nothing from circuit 2 (F-80)', async () => {
    const text = printed(
      (await pdf('circuit1', { ...RANGE, circuit_id: String(CIRCUIT_1) }))
        .body as Buffer,
    );

    expect(text).toContain('Filtro de alcance Circuito: HRPE2E circuit 1');
    expect(text).not.toContain(NODE_2);
    expect(text).not.toContain('HRPE2E circuit 2');
  });

  it('answers an unauthorized element with the JSON 404 of the exports, never naming it', async () => {
    const response = await get('circuit1', PATH, {
      ...RANGE,
      circuit_id: String(CIRCUIT_2),
    });

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.body.message).toBe(SELECTION_NOT_FOUND);
    expect(JSON.stringify(response.body)).not.toContain('HRPE2E circuit');
  });

  it.each([
    [
      'more than one scope filter',
      { circuit_id: String(CIRCUIT_1), node_id: NODE_1 },
    ],
    [
      'a range over 366 days',
      { from: '2024-01-01T00:00:00Z', to: '2025-04-02T05:00:00Z' },
    ],
    ['an invalid date', { from: 'yesterday' }],
  ])('answers %s with a JSON 400', async (_label, params) => {
    const response = await get('admin', PATH, { ...RANGE, ...params });

    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
  });

  it('prints the same report for the same past range without open faults, apart from the generation time (F-79)', async () => {
    // An open fault would be measured up to the generation time (DEC-EXP §2); the fixture has none.
    const lines = async () => {
      const all = pdfTextLines((await pdf('node1')).body as Buffer);
      const generated = all.indexOf('Generado el (America/Bogota)');
      expect(generated).toBeGreaterThanOrEqual(0);
      return all.filter((_line, index) => index !== generated + 1);
    };

    expect(await lines()).toEqual(await lines());
  });

  // Last: it renames the circuit-1 user, which no other test reads the name of.
  it('prints a requesting user whose name is outside Windows-1252 as the user API stored it (F-78)', async () => {
    const name = 'Łukasz Nguyễn Δημήτρης Дмитрий 王';
    if (!started) throw new Error(`${LABEL} app did not start`);
    const [{ id }] = (await started.dataSource.query(
      'SELECT id FROM users WHERE username = $1',
      [USERS.circuit1],
    )) as Array<{ id: number }>;
    const admin = await token('admin');
    await request(server())
      .patch(`/users/${id}`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ full_name: name })
      .expect(200);

    const body = (
      await pdf('circuit1', { ...RANGE, circuit_id: String(CIRCUIT_1) })
    ).body as Buffer;

    // Every character the embedded font has, and "?" for the Chinese one it does not.
    expect(printed(body)).toContain(
      'Solicitado por Łukasz Nguyễn Δημήτρης Дмитрий ?',
    );
  });
});
