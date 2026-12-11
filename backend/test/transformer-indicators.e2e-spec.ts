import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { TransformerHistoryIndicatorsResponseDto } from '../src/history/dto/transformer-indicators.dto';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';

// SCRUM-323 · F-71: GET /history/transformers against a real PostgreSQL database through HTTP.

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
const ALL_HW_IDS = [HW_1A_OLD, HW_1A_NEW, HW_1B, HW_2A, HW_3A, HW_FUSE_1R];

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
const NULL_STATS = { avg: null, max: null, min: null, count: 0 };

// Tuple: [hwId, customId, recordedAt, load, vuf, cuf]
const SMAC_FIXTURE: ReadonlyArray<
  readonly [string, string, string, number | null, number | null, number | null]
> = [
  [HW_1A_OLD, TRAFO_1A, '2025-03-09T23:59:59-05:00', 150, 9, 25], // before FROM
  [HW_1A_OLD, TRAFO_1A, '2025-03-10T00:00:00-05:00', 70.5, 1.5, 8], // at FROM (old HW)
  [HW_1A_NEW, TRAFO_1A, '2025-03-10T16:00:00-05:00', 95.5, 2.5, 12], // Day 1 (new HW)
  [HW_1A_NEW, TRAFO_1A, '2025-03-12T00:00:00-05:00', 140, 8, 20], // at TO (excluded)
  [HW_1B, TRAFO_1B, '2025-03-11T10:00:00-05:00', 90, 2, 10], // Day 2 (at threshold)
  [HW_1B, TRAFO_1B, '2025-03-11T14:00:00-05:00', 60, 1, 4], // Day 2
  [HW_2A, TRAFO_2A, '2025-03-10T12:00:00-05:00', 80, null, null], // partial NULL
  [HW_2A, TRAFO_2A, '2025-03-10T14:00:00-05:00', null, null, null], // all NULL
];

function indicatorsPath(
  from: string,
  to: string,
  params: Array<[string, string]> = [],
): string {
  return `/history/transformers?${new URLSearchParams([['from', from], ['to', to], ...params]).toString()}`;
}

async function remove(dataSource: DataSource): Promise<void> {
  const own = `${PREFIX}%`;
  const steps: Array<[string, unknown[]]> = [
    ['DELETE FROM smac_vc_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM last_smac_vc_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM users WHERE username = ANY($1)', [Object.values(USERS)]],
    ['DELETE FROM fuses WHERE custom_id LIKE $1', [own]],
    ['DELETE FROM fuses_sets WHERE node_id = ANY($1)', [FIXTURE_NODES]],
    ['DELETE FROM trafos WHERE node_id = ANY($1)', [FIXTURE_NODES]],
    ['DELETE FROM devices WHERE hw_id = ANY($1)', [ALL_HW_IDS]],
    ['DELETE FROM nodes WHERE name = ANY($1)', [FIXTURE_NODES]],
    ['DELETE FROM circuits WHERE id = ANY($1)', [[CIRCUIT_1, CIRCUIT_2]]],
  ];
  for (const [sql, params] of steps) {
    await dataSource.query(sql, params);
  }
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

  for (const [hwId, type] of [
    [HW_1A_OLD, 'smac'],
    [HW_1A_NEW, 'smac'],
    [HW_1B, 'smac'],
    [HW_2A, 'smac'],
    [HW_3A, 'smac'],
    [HW_FUSE_1R, 'falcon'],
  ] as const) {
    await dataSource.query(
      'INSERT INTO devices (hw_id, device_type) VALUES ($1, $2)',
      [hwId, type],
    );
  }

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

  await dataSource.query('INSERT INTO fuses_sets (id, node_id) VALUES ($1, $2)', [
    FUSE_SET_1,
    NODE_1,
  ]);
  await dataSource.query(
    "INSERT INTO fuses (custom_id, fuses_set_id, phase, current_hw_id) VALUES ($1, $2, 'R', $3)",
    [FUSE_1R, FUSE_SET_1, HW_FUSE_1R],
  );

  for (const [hwId, customId, recordedAt, load, vuf, cuf] of SMAC_FIXTURE) {
    await dataSource.query(
      `INSERT INTO smac_vc_values (hw_id, custom_id, recorded_at, internal_temperature, battery_per,
                                   va, vb, vc, ia, ib, ic, in_, cuf_percent, vuf_percent, load_percent)
       VALUES ($1, $2, $3, 35, 95, 120, 120, 120, 10, 10, 10, 0.5, $4, $5, $6)`,
      [hwId, customId, recordedAt, cuf, vuf, load],
    );
  }

  const hash = await bcrypt.hash(PASSWORD, 4);
  const accounts: Array<[string, string, Array<[string, string]>]> = [
    [USERS.admin, 'Colbits administrator', []],
    [USERS.circuit1, 'consultation user', [['circuit', String(CIRCUIT_1)]]],
    [USERS.circuit2, 'consultation user', [['circuit', String(CIRCUIT_2)]]],
    [USERS.deviceTrafo, 'consultation user', [['device', HW_1A_NEW]]],
    [USERS.deviceFuse, 'consultation user', [['device', FUSE_1R]]],
    [USERS.noScope, 'consultation user', []],
  ];
  for (const [username, role, scopes] of accounts) {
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
  }
}

describe('GET /history/transformers (SCRUM-323 · F-71)', () => {
  let started: IsolatedApp | undefined;
  let tokens: Record<keyof typeof USERS, string>;

  const server = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app.getHttpServer();
  };

  const get = (path: string, token: string) =>
    request(server()).get(path).set('Authorization', `Bearer ${token}`);

  const getOk = async (
    path: string,
    token: string,
  ): Promise<TransformerHistoryIndicatorsResponseDto> =>
    (await get(path, token).expect(200))
      .body as TransformerHistoryIndicatorsResponseDto;

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove, create: createFixtures });
    try {
      const entries = await Promise.all(
        (Object.entries(USERS) as Array<[keyof typeof USERS, string]>).map(
          async ([key, username]) => {
            const res = await request(server())
              .post('/auth/login')
              .send({ username, password: PASSWORD })
              .expect(200);
            return [key, res.body.access_token as string] as const;
          },
        ),
      );
      tokens = Object.fromEntries(entries) as Record<keyof typeof USERS, string>;
    } catch (error) {
      await stopIsolatedApp(started, LABEL, remove);
      throw error;
    }
  });

  afterAll(() => stopIsolatedApp(started, LABEL, remove));

  it('requires authentication and validates query parameters before database access', async () => {
    await request(server()).get(indicatorsPath(FROM, TO)).expect(401);
    await get(indicatorsPath(FROM, TO), 'invalid-token').expect(401);
    await get(
      indicatorsPath(FROM, TO, [['node_id', NODE_1]]),
      tokens.admin,
    ).expect(400);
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

    expect(body.summary).toMatchObject({
      transformer_count: 2,
      transformers_with_data: 2,
      reading_count: 4,
      load_percent: { avg: 79, max: 95.5, min: 60, count: 4 },
      vuf_percent: { avg: 1.75, max: 2.5, min: 1, count: 4 },
      cuf_percent: { avg: 8.5, max: 12, min: 4, count: 4 },
      exceedances: { overload: 1, voltage_unbalance: 1 },
    });

    expect(body.series).toHaveLength(2);
    expect(body.series[0]).toMatchObject({
      start: '2025-03-10T05:00:00.000Z',
      end: '2025-03-11T05:00:00.000Z',
      is_partial: false,
      reading_count: 2,
      load_percent: { avg: 83, max: 95.5, min: 70.5, count: 2 },
    });
    expect(body.series[1]).toMatchObject({
      start: '2025-03-11T05:00:00.000Z',
      end: '2025-03-12T05:00:00.000Z',
      is_partial: false,
      reading_count: 2,
      load_percent: { avg: 75, max: 90, min: 60, count: 2 },
    });

    expect(body.transformers.map((t) => t.id)).toEqual([TRAFO_1A, TRAFO_1B]);
    expect(body.transformers[0].load_percent).toEqual({
      avg: 83,
      max: 95.5,
      min: 70.5,
      count: 2,
    });
    expect(body.transformers[1].exceedances).toMatchObject({
      overload: 0,
      voltage_unbalance: 0,
    });
  });

  it('enforces circuit, device-level transformer, fuse-only fail-closed, and empty scope isolation', async () => {
    const c1 = await getOk(indicatorsPath(FROM, TO), tokens.circuit1);
    expect(c1.transformers.map((t) => t.id)).toEqual([TRAFO_1A, TRAFO_1B]);
    await get(
      indicatorsPath(FROM, TO, [['circuit_id', String(CIRCUIT_2)]]),
      tokens.circuit1,
    ).expect(404);

    const devTrafo = await getOk(indicatorsPath(FROM, TO), tokens.deviceTrafo);
    expect(devTrafo.summary.transformer_count).toBe(1);
    expect(devTrafo.summary.reading_count).toBe(2);
    expect(devTrafo.transformers.map((t) => t.id)).toEqual([TRAFO_1A]);

    const devFuse = await getOk(indicatorsPath(FROM, TO), tokens.deviceFuse);
    expect(devFuse.summary.transformer_count).toBe(0);
    expect(devFuse.transformers).toEqual([]);

    const noScope = await getOk(indicatorsPath(FROM, TO), tokens.noScope);
    expect(noScope.summary.transformer_count).toBe(0);
    await get(
      indicatorsPath(FROM, TO, [['node', NODE_1]]),
      tokens.noScope,
    ).expect(404);
  });

  it('preserves missing data and partial NULL measurements without coercing to 0', async () => {
    const c2 = await getOk(indicatorsPath(FROM, TO), tokens.circuit2);
    expect(c2.summary).toMatchObject({
      transformer_count: 2,
      transformers_with_data: 1,
      reading_count: 2,
      load_percent: { avg: 80, max: 80, min: 80, count: 1 },
      vuf_percent: NULL_STATS,
      cuf_percent: NULL_STATS,
    });
    expect(c2.series[1].reading_count).toBe(0);
    expect(c2.series[1].load_percent).toEqual(NULL_STATS);
    expect(c2.transformers.map((t) => [t.id, t.has_data, t.reading_count])).toEqual([
      [TRAFO_2A, true, 2],
      [TRAFO_3A, false, 0],
    ]);
    expect(c2.transformers[1].load_percent).toEqual(NULL_STATS);

    const emptyRange = await getOk(
      indicatorsPath(EMPTY_FROM, EMPTY_TO),
      tokens.circuit1,
    );
    expect(emptyRange.summary).toMatchObject({
      transformer_count: 2,
      transformers_with_data: 0,
      reading_count: 0,
      load_percent: NULL_STATS,
    });
    expect(emptyRange.series.every((b) => b.reading_count === 0)).toBe(true);
  });
});
