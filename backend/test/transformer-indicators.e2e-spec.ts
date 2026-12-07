import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';

// SCRUM-323 · F-71: GET /history/transformers against a real PostgreSQL database through HTTP.
// Verifies a known SMAC fixture (exact averages, extrema, exceedances, daily Bogota buckets,
// critical-first ranking, and hardware-replacement continuity), half-open [from, to) date
// isolation, scope and device-level isolation, and missing / partial NULL data handling.

const LABEL = 'SCRUM-323 transformer indicators';
const PASSWORD = randomBytes(18).toString('base64url');
const PREFIX = 'TRIE2E';

const CIRCUIT_1 = 997_901;
const CIRCUIT_2 = 997_902;
const FUSE_SET_1 = 997_001;

const NODE_1 = 'TRIE2E0001';
const NODE_2 = 'TRIE2E0002';
const NODE_3 = 'TRIE2E0003';
const FIXTURE_NODES = [NODE_1, NODE_2, NODE_3];

const TRAFO_1A = `${NODE_1}-T1-3`;
const TRAFO_1B = `${NODE_1}-T2-3`;
const TRAFO_2A = `${NODE_2}-T1-2`;
const TRAFO_3A = `${NODE_3}-T1-3`;
const FUSE_1R = `${NODE_1}-R`;

const HW_1A_OLD = 'TRIE2E-SMAC-1A-OLD';
const HW_1A_NEW = 'TRIE2E-SMAC-1A-NEW';
const HW_1B = 'TRIE2E-SMAC-1B';
const HW_2A = 'TRIE2E-SMAC-2A';
const HW_3A = 'TRIE2E-SMAC-3A';
const HW_FUSE_1R = 'TRIE2E-FALCON-1R';
const ALL_HW_IDS = [
  HW_1A_OLD,
  HW_1A_NEW,
  HW_1B,
  HW_2A,
  HW_3A,
  HW_FUSE_1R,
];

const USERS = {
  admin: 'trafo-ind-e2e-admin@test.local',
  circuit1: 'trafo-ind-e2e-circuit1@test.local',
  circuit2: 'trafo-ind-e2e-circuit2@test.local',
  deviceTrafo: 'trafo-ind-e2e-deviceTrafo@test.local',
  deviceFuse: 'trafo-ind-e2e-deviceFuse@test.local',
  noScope: 'trafo-ind-e2e-noScope@test.local',
};

const FROM = '2025-03-10T00:00:00-05:00';
const TO = '2025-03-12T00:00:00-05:00';
const EMPTY_FROM = '2025-03-15T00:00:00-05:00';
const EMPTY_TO = '2025-03-17T00:00:00-05:00';

interface MetricStatsBody {
  avg: number | null;
  max: number | null;
  min: number | null;
  count: number;
}

interface ExceedancesBody {
  overload: number;
  voltage_unbalance: number;
  current_unbalance: number | null;
}

interface TransformerIndicatorsBody {
  generated_at: string;
  from: string;
  to: string;
  timezone: string;
  interval: string;
  filters: Array<{ type: string; id: string }>;
  thresholds: {
    overload_percent: number;
    voltage_unbalance_percent: number;
    current_unbalance_percent: number | null;
  };
  summary: {
    transformer_count: number;
    transformers_with_data: number;
    reading_count: number;
    load_percent: MetricStatsBody;
    vuf_percent: MetricStatsBody;
    cuf_percent: MetricStatsBody;
    exceedances: ExceedancesBody;
  };
  series: Array<{
    start: string;
    end: string;
    is_partial: boolean;
    reading_count: number;
    load_percent: MetricStatsBody;
    vuf_percent: MetricStatsBody;
    cuf_percent: MetricStatsBody;
  }>;
  transformers: Array<{
    id: string;
    node: string;
    circuit_id: number;
    circuit_name: string;
    substation_id: number;
    substation_name: string;
    has_data: boolean;
    reading_count: number;
    load_percent: MetricStatsBody;
    vuf_percent: MetricStatsBody;
    cuf_percent: MetricStatsBody;
    exceedances: ExceedancesBody;
  }>;
}

interface ErrorBody {
  statusCode: number;
  message: string;
  error: string;
}

function indicatorsPath(
  from: string,
  to: string,
  params: Array<[string, string]> = [],
): string {
  const qs = new URLSearchParams([
    ['from', from],
    ['to', to],
    ...params,
  ]);
  return `/history/transformers?${qs.toString()}`;
}

async function remove(dataSource: DataSource): Promise<void> {
  const own = `${PREFIX}%`;
  for (const table of ['smac_vc_values', 'last_smac_vc_values']) {
    await dataSource.query(
      `DELETE FROM ${table} WHERE custom_id LIKE $1 OR hw_id = ANY($2)`,
      [own, ALL_HW_IDS],
    );
  }
  await dataSource.query('DELETE FROM users WHERE username = ANY($1)', [
    Object.values(USERS),
  ]);
  await dataSource.query('DELETE FROM fuses WHERE custom_id LIKE $1', [own]);
  await dataSource.query('DELETE FROM fuses_sets WHERE node_id = ANY($1)', [
    FIXTURE_NODES,
  ]);
  await dataSource.query('DELETE FROM trafos WHERE node_id = ANY($1)', [
    FIXTURE_NODES,
  ]);
  await dataSource.query('DELETE FROM devices WHERE hw_id = ANY($1)', [
    ALL_HW_IDS,
  ]);
  await dataSource.query('DELETE FROM nodes WHERE name = ANY($1)', [
    FIXTURE_NODES,
  ]);
  await dataSource.query('DELETE FROM circuits WHERE id = ANY($1)', [
    [CIRCUIT_1, CIRCUIT_2],
  ]);
}

async function insertSmacVc(
  dataSource: DataSource,
  row: {
    hwId: string;
    customId: string;
    recordedAt: string;
    load: number | null;
    vuf: number | null;
    cuf: number | null;
  },
): Promise<void> {
  await dataSource.query(
    `INSERT INTO smac_vc_values (hw_id, custom_id, recorded_at, internal_temperature, battery_per,
                                 va, vb, vc, ia, ib, ic, in_, cuf_percent, vuf_percent, load_percent)
     VALUES ($1, $2, $3, 35, 95, 120, 120, 120, 10, 10, 10, 0.5, $4, $5, $6)`,
    [row.hwId, row.customId, row.recordedAt, row.cuf, row.vuf, row.load],
  );
}

async function createFixtures(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'INSERT INTO circuits (id, name, substation_id) VALUES ($1, $2, 1), ($3, $4, 1)',
    [CIRCUIT_1, 'TRIE2E circuit 1', CIRCUIT_2, 'TRIE2E circuit 2'],
  );

  for (const [node, circuitId] of [
    [NODE_1, CIRCUIT_1],
    [NODE_2, CIRCUIT_2],
    [NODE_3, CIRCUIT_2],
  ] as const) {
    await dataSource.query(
      'INSERT INTO nodes (name, circuit_id, latitude, longitude) VALUES ($1, $2, 3.5, -75.5)',
      [node, circuitId],
    );
  }

  for (const hwId of [HW_1A_OLD, HW_1A_NEW, HW_1B, HW_2A, HW_3A]) {
    await dataSource.query(
      "INSERT INTO devices (hw_id, device_type) VALUES ($1, 'smac')",
      [hwId],
    );
  }
  await dataSource.query(
    "INSERT INTO devices (hw_id, device_type) VALUES ($1, 'falcon')",
    [HW_FUSE_1R],
  );

  for (const [customId, nodeId, hwId] of [
    [TRAFO_1A, NODE_1, HW_1A_NEW],
    [TRAFO_1B, NODE_1, HW_1B],
    [TRAFO_2A, NODE_2, HW_2A],
    [TRAFO_3A, NODE_3, HW_3A],
  ] as const) {
    await dataSource.query(
      'INSERT INTO trafos (custom_id, node_id, rated_kva, current_hw_id) VALUES ($1, $2, 75, $3)',
      [customId, nodeId, hwId],
    );
  }

  await dataSource.query(
    'INSERT INTO fuses_sets (id, node_id) VALUES ($1, $2)',
    [FUSE_SET_1, NODE_1],
  );
  await dataSource.query(
    "INSERT INTO fuses (custom_id, fuses_set_id, phase, current_hw_id) VALUES ($1, $2, 'R', $3)",
    [FUSE_1R, FUSE_SET_1, HW_FUSE_1R],
  );

  // Known SMAC readings:
  const rows = [
    // TRAFO_1A: 1s before FROM -> excluded
    {
      hwId: HW_1A_OLD,
      customId: TRAFO_1A,
      recordedAt: '2025-03-09T23:59:59-05:00',
      load: 150,
      vuf: 9,
      cuf: 25,
    },
    // TRAFO_1A: exactly FROM on old hardware (tests inclusive start + F-75 replacement continuity)
    {
      hwId: HW_1A_OLD,
      customId: TRAFO_1A,
      recordedAt: '2025-03-10T00:00:00-05:00',
      load: 70.5,
      vuf: 1.5,
      cuf: 8,
    },
    // TRAFO_1A: Day 1 on new hardware (exceeds overload > 90 and vuf > 2)
    {
      hwId: HW_1A_NEW,
      customId: TRAFO_1A,
      recordedAt: '2025-03-10T16:00:00-05:00',
      load: 95.5,
      vuf: 2.5,
      cuf: 12,
    },
    // TRAFO_1A: exactly TO -> excluded (half-open [from, to))
    {
      hwId: HW_1A_NEW,
      customId: TRAFO_1A,
      recordedAt: '2025-03-12T00:00:00-05:00',
      load: 140,
      vuf: 8,
      cuf: 20,
    },
    // TRAFO_1B (sibling on NODE_1): Day 2 values equal to thresholds 90 / 2 do NOT exceed
    {
      hwId: HW_1B,
      customId: TRAFO_1B,
      recordedAt: '2025-03-11T10:00:00-05:00',
      load: 90,
      vuf: 2,
      cuf: 10,
    },
    {
      hwId: HW_1B,
      customId: TRAFO_1B,
      recordedAt: '2025-03-11T14:00:00-05:00',
      load: 60,
      vuf: 1,
      cuf: 4,
    },
    // TRAFO_2A (CIRCUIT_2): partial NULLs on Day 1
    {
      hwId: HW_2A,
      customId: TRAFO_2A,
      recordedAt: '2025-03-10T12:00:00-05:00',
      load: 80,
      vuf: null,
      cuf: null,
    },
    {
      hwId: HW_2A,
      customId: TRAFO_2A,
      recordedAt: '2025-03-10T14:00:00-05:00',
      load: null,
      vuf: null,
      cuf: null,
    },
    // TRAFO_3A (CIRCUIT_2): zero readings in range (missing data)
  ];

  for (const row of rows) {
    await insertSmacVc(dataSource, row);
  }

  const hash = await bcrypt.hash(PASSWORD, 4);
  const createUser = async (
    username: string,
    role: 'Colbits administrator' | 'consultation user',
    scopes: Array<[string, string]> = [],
  ) => {
    const [{ id }]: Array<{ id: number }> = await dataSource.query(
      'INSERT INTO users (username, password_hash, role, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
      [username, hash, role],
    );
    for (const [entityType, entityId] of scopes) {
      await dataSource.query(
        'INSERT INTO user_scopes (user_id, entity_type, entity_id) VALUES ($1, $2, $3)',
        [id, entityType, entityId],
      );
    }
  };

  await createUser(USERS.admin, 'Colbits administrator');
  await createUser(USERS.circuit1, 'consultation user', [
    ['circuit', String(CIRCUIT_1)],
  ]);
  await createUser(USERS.circuit2, 'consultation user', [
    ['circuit', String(CIRCUIT_2)],
  ]);
  await createUser(USERS.deviceTrafo, 'consultation user', [
    ['device', HW_1A_NEW],
  ]);
  await createUser(USERS.deviceFuse, 'consultation user', [
    ['device', FUSE_1R],
  ]);
  await createUser(USERS.noScope, 'consultation user');
}

describe('GET /history/transformers (SCRUM-323 · F-71)', () => {
  let started: IsolatedApp | undefined;
  let tokens: Record<keyof typeof USERS, string>;

  const server = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app.getHttpServer();
  };

  const login = async (username: string): Promise<string> => {
    const res = await request(server())
      .post('/auth/login')
      .send({ username, password: PASSWORD })
      .expect(200);
    return res.body.access_token as string;
  };

  const get = (path: string, token: string) =>
    request(server()).get(path).set('Authorization', `Bearer ${token}`);

  const getOk = async (
    path: string,
    token: string,
  ): Promise<TransformerIndicatorsBody> =>
    (await get(path, token).expect(200)).body as TransformerIndicatorsBody;

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove, create: createFixtures });
    try {
      tokens = {
        admin: await login(USERS.admin),
        circuit1: await login(USERS.circuit1),
        circuit2: await login(USERS.circuit2),
        deviceTrafo: await login(USERS.deviceTrafo),
        deviceFuse: await login(USERS.deviceFuse),
        noScope: await login(USERS.noScope),
      };
    } catch (error) {
      await stopIsolatedApp(started, LABEL, remove);
      throw error;
    }
  });

  afterAll(() => stopIsolatedApp(started, LABEL, remove));

  it('requires authentication and validates query parameters before database access', async () => {
    await request(server()).get(indicatorsPath(FROM, TO)).expect(401);
    await get(indicatorsPath(FROM, TO), 'invalid-token').expect(401);

    const bad = await get(
      indicatorsPath(FROM, TO, [['node_id', NODE_1]]),
      tokens.admin,
    ).expect(400);
    expect((bad.body as ErrorBody).statusCode).toBe(400);
  });

  it('matches known SMAC fixture values, Bogota buckets, ranking, and replacement continuity', async () => {
    const body = await getOk(
      indicatorsPath(FROM, TO, [['circuit_id', String(CIRCUIT_1)]]),
      tokens.admin,
    );

    expect(body.from).toBe('2025-03-10T05:00:00.000Z');
    expect(body.to).toBe('2025-03-12T05:00:00.000Z');
    expect(body.timezone).toBe('America/Bogota');
    expect(body.interval).toBe('day');
    expect(body.filters).toEqual([{ type: 'circuit', id: String(CIRCUIT_1) }]);

    expect(body.summary.transformer_count).toBe(2);
    expect(body.summary.transformers_with_data).toBe(2);
    expect(body.summary.reading_count).toBe(4);
    expect(body.summary.load_percent).toEqual({
      avg: 79,
      max: 95.5,
      min: 60,
      count: 4,
    });
    expect(body.summary.vuf_percent).toEqual({
      avg: 1.75,
      max: 2.5,
      min: 1,
      count: 4,
    });
    expect(body.summary.cuf_percent).toEqual({
      avg: 8.5,
      max: 12,
      min: 4,
      count: 4,
    });
    expect(body.summary.exceedances.overload).toBe(1);
    expect(body.summary.exceedances.voltage_unbalance).toBe(1);

    expect(body.series).toEqual([
      {
        start: '2025-03-10T05:00:00.000Z',
        end: '2025-03-11T05:00:00.000Z',
        is_partial: false,
        reading_count: 2,
        load_percent: { avg: 83, max: 95.5, min: 70.5, count: 2 },
        vuf_percent: { avg: 2, max: 2.5, min: 1.5, count: 2 },
        cuf_percent: { avg: 10, max: 12, min: 8, count: 2 },
      },
      {
        start: '2025-03-11T05:00:00.000Z',
        end: '2025-03-12T05:00:00.000Z',
        is_partial: false,
        reading_count: 2,
        load_percent: { avg: 75, max: 90, min: 60, count: 2 },
        vuf_percent: { avg: 1.5, max: 2, min: 1, count: 2 },
        cuf_percent: { avg: 7, max: 10, min: 4, count: 2 },
      },
    ]);

    expect(body.transformers.map((t) => t.id)).toEqual([TRAFO_1A, TRAFO_1B]);
    expect(body.transformers[0].load_percent).toEqual({
      avg: 83,
      max: 95.5,
      min: 70.5,
      count: 2,
    });
    expect(body.transformers[1].exceedances.overload).toBe(0);
    expect(body.transformers[1].exceedances.voltage_unbalance).toBe(0);
  });

  it('enforces circuit, device-level transformer, fuse-only fail-closed, and empty scope isolation', async () => {
    // Circuit 1 user sees only circuit 1 transformers and gets 404 for circuit 2
    const c1 = await getOk(indicatorsPath(FROM, TO), tokens.circuit1);
    expect(c1.transformers.map((t) => t.id)).toEqual([TRAFO_1A, TRAFO_1B]);
    await get(
      indicatorsPath(FROM, TO, [['circuit_id', String(CIRCUIT_2)]]),
      tokens.circuit1,
    ).expect(404);

    // Transformer device user sees only TRAFO_1A (including old hardware rows), never sibling TRAFO_1B
    const devTrafo = await getOk(indicatorsPath(FROM, TO), tokens.deviceTrafo);
    expect(devTrafo.summary.transformer_count).toBe(1);
    expect(devTrafo.summary.reading_count).toBe(2);
    expect(devTrafo.transformers.map((t) => t.id)).toEqual([TRAFO_1A]);
    expect(devTrafo.transformers[0].load_percent).toEqual({
      avg: 83,
      max: 95.5,
      min: 70.5,
      count: 2,
    });

    // Fuse-only device user on NODE_1 sees zero transformers (fail closed)
    const devFuse = await getOk(indicatorsPath(FROM, TO), tokens.deviceFuse);
    expect(devFuse.summary.transformer_count).toBe(0);
    expect(devFuse.summary.reading_count).toBe(0);
    expect(devFuse.transformers).toEqual([]);

    // User with empty scope gets zero summary without filters and 404 with any filter
    const noScope = await getOk(indicatorsPath(FROM, TO), tokens.noScope);
    expect(noScope.summary.transformer_count).toBe(0);
    expect(noScope.transformers).toEqual([]);
    await get(
      indicatorsPath(FROM, TO, [['node', NODE_1]]),
      tokens.noScope,
    ).expect(404);
  });

  it('preserves missing data and partial NULL measurements without coercing to 0', async () => {
    // Circuit 2: TRAFO_2A has partial NULLs (load=80, vuf=null, cuf=null), TRAFO_3A has no readings
    const c2 = await getOk(indicatorsPath(FROM, TO), tokens.circuit2);
    expect(c2.summary.transformer_count).toBe(2);
    expect(c2.summary.transformers_with_data).toBe(1);
    expect(c2.summary.reading_count).toBe(2);
    expect(c2.summary.load_percent).toEqual({
      avg: 80,
      max: 80,
      min: 80,
      count: 1,
    });
    expect(c2.summary.vuf_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });
    expect(c2.summary.cuf_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });
    expect(c2.series[1].reading_count).toBe(0);
    expect(c2.series[1].load_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });

    expect(c2.transformers.map((t) => [t.id, t.has_data])).toEqual([
      [TRAFO_2A, true],
      [TRAFO_3A, false],
    ]);
    expect(c2.transformers[1].reading_count).toBe(0);
    expect(c2.transformers[1].load_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });

    // Empty period for circuit 1 still returns the scoped transformers with has_data: false and nulls
    const emptyRange = await getOk(
      indicatorsPath(EMPTY_FROM, EMPTY_TO),
      tokens.circuit1,
    );
    expect(emptyRange.summary.transformer_count).toBe(2);
    expect(emptyRange.summary.transformers_with_data).toBe(0);
    expect(emptyRange.summary.reading_count).toBe(0);
    expect(emptyRange.summary.load_percent).toEqual({
      avg: null,
      max: null,
      min: null,
      count: 0,
    });
    expect(emptyRange.series).toHaveLength(2);
    expect(emptyRange.series.every((b) => b.reading_count === 0)).toBe(true);
  });
});
