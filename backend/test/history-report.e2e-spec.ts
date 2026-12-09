import * as bcrypt from 'bcrypt';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { FaultIndicatorsResponseDto } from '../src/faults/dto/fault-indicators.dto';
import type { FaultIndicatorsQuery } from '../src/faults/fault-indicators.service';
import { FaultsService } from '../src/faults/faults.service';
import {
  type HistoryReport,
  HistoryReportService,
} from '../src/faults/report/history-report.service';
import { ScopeService } from '../src/scope/scope.service';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';

// SCRUM-327 · US25 (F-76, F-78, F-80): history report data (faults, metadata, coverage) against a
// real PostgreSQL database, through the Nest container (the export endpoints come in Phase 2).
//
// Fixture (own network, prefix HRPE2E), period 2025-04-01 00:00 to 2025-04-02 00:00 Bogotá:
//   circuit 1 · node 1: fuse set A (fuses A-R, A-S), fuse set B (B-T installed, B-R not
//                       installed), transformer T1 (SMAC)
//   circuit 2 · node 2: fuse set C (fuse 2R)
// Faults (FUSE_OPENING 131420): A: R 10:00–10:20 + S 10:02–10:30 (one fault, R+S, 30 min);
//   B: T 14:00–14:10 (10 min); C: R 08:00–08:45 (45 min).
// Records, hours after the start (Falcon threshold 9 h, SMAC 3 h) and expected missing time:
//   A-R  −2 (old hardware), 10, 18     → 3 h  (pre-window record covers to 7 h; next at 10 h)
//   A-S   4, 12, 20                    → 4 h  (no record before the window)
//   B-T   0, 2                         → 13 h (silent from 2 + 9 = 11 h to the end)
//   T1    vc 0, vc 6, pw 8, pf 10, vc 22 → 12 h (gaps 6→3 h and 12→9 h; three SMAC tables)
//   2R    0, 8, 16, 24, 30 (after the end) → 0 h
//   B-R   not installed (current_hw_id NULL): never counted

const LABEL = 'SCRUM-327 history report';
const PASSWORD = randomBytes(18).toString('base64url');
const PREFIX = 'HRPE2E';

const CIRCUIT_1 = 996_901;
const CIRCUIT_2 = 996_902;
const UNKNOWN_CIRCUIT = 996_999;
const SET_A = 996_001;
const SET_B = 996_002;
const SET_C = 996_003;

const NODE_1 = 'HRPE2E0001';
const NODE_2 = 'HRPE2E0002';
const FIXTURE_NODES = [NODE_1, NODE_2];

const FUSE_AR = `${NODE_1}-A-R`;
const FUSE_AS = `${NODE_1}-A-S`;
const FUSE_BT = `${NODE_1}-B-T`;
const FUSE_BR = `${NODE_1}-B-R`;
const FUSE_2R = `${NODE_2}-R`;
const TRAFO_1 = `${NODE_1}-T1-3`;

const HW = {
  AR_OLD: 'HRPE2E-FAL-AR-OLD',
  AR: 'HRPE2E-FAL-AR',
  AS: 'HRPE2E-FAL-AS',
  BT: 'HRPE2E-FAL-BT',
  R2: 'HRPE2E-FAL-2R',
  T1: 'HRPE2E-SMAC-T1',
};
const ALL_HW_IDS = Object.values(HW);

const USERS = {
  admin: 'history-report-e2e-admin@test.local',
  node1: 'history-report-e2e-node1@test.local',
  circuit1: 'history-report-e2e-circuit1@test.local',
  deviceFuse: 'history-report-e2e-device-fuse@test.local',
  deviceSmac: 'history-report-e2e-device-smac@test.local',
  noScope: 'history-report-e2e-no-scope@test.local',
  mixed: 'history-report-e2e-mixed@test.local',
};
const NODE1_FULL_NAME = 'Ana María Pérez';

const START_MS = Date.parse('2025-04-01T00:00:00-05:00');
const HOUR = 3_600_000;
const FROM = new Date(START_MS);
const TO = new Date(START_MS + 24 * HOUR);
const NOW = new Date('2026-12-09T15:00:00.000Z');
const SELECTION_NOT_FOUND = 'Selected scope element not found';

const at = (hours: number): string => new Date(START_MS + hours * HOUR).toISOString();
const local = (time: string): string => `2025-04-01T${time}:00-05:00`;

const FALCON_RECORDS: ReadonlyArray<readonly [string, string, number]> = [
  [HW.AR_OLD, FUSE_AR, -2],
  [HW.AR, FUSE_AR, 10],
  [HW.AR, FUSE_AR, 18],
  [HW.AS, FUSE_AS, 4],
  [HW.AS, FUSE_AS, 12],
  [HW.AS, FUSE_AS, 20],
  [HW.BT, FUSE_BT, 0],
  [HW.BT, FUSE_BT, 2],
  [HW.R2, FUSE_2R, 0],
  [HW.R2, FUSE_2R, 8],
  [HW.R2, FUSE_2R, 16],
  [HW.R2, FUSE_2R, 24],
  [HW.R2, FUSE_2R, 30],
];

const SMAC_RECORDS: ReadonlyArray<readonly ['smac_vc_values' | 'smac_pw_values' | 'smac_pf_values', number]> = [
  ['smac_vc_values', 0],
  ['smac_vc_values', 6],
  ['smac_pw_values', 8],
  ['smac_pf_values', 10],
  ['smac_vc_values', 22],
];

// [hwId, fuse, SET or CLEAR, local time]
const ALARMS: ReadonlyArray<readonly [string, string, 'SET' | 'CLEAR', string]> = [
  [HW.AR, FUSE_AR, 'SET', '10:00'],
  [HW.AS, FUSE_AS, 'SET', '10:02'],
  [HW.AR, FUSE_AR, 'CLEAR', '10:20'],
  [HW.AS, FUSE_AS, 'CLEAR', '10:30'],
  [HW.BT, FUSE_BT, 'SET', '14:00'],
  [HW.BT, FUSE_BT, 'CLEAR', '14:10'],
  [HW.R2, FUSE_2R, 'SET', '08:00'],
  [HW.R2, FUSE_2R, 'CLEAR', '08:45'],
];

async function remove(dataSource: DataSource): Promise<void> {
  const own = `${PREFIX}%`;
  const steps: Array<[string, unknown[]]> = [
    ['DELETE FROM alarms WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM falcon_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM smac_vc_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM smac_pw_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
    ['DELETE FROM smac_pf_values WHERE custom_id LIKE $1 OR hw_id = ANY($2)', [own, ALL_HW_IDS]],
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

const userIds: Partial<Record<keyof typeof USERS, number>> = {};

async function createFixtures(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'INSERT INTO circuits (id, name, substation_id) VALUES ($1, $2, 1), ($3, $4, 1)',
    [CIRCUIT_1, 'HRPE2E circuit 1', CIRCUIT_2, 'HRPE2E circuit 2'],
  );
  for (const [node, circuitId] of [
    [NODE_1, CIRCUIT_1],
    [NODE_2, CIRCUIT_2],
  ] as const) {
    await dataSource.query(
      'INSERT INTO nodes (name, circuit_id, latitude, longitude) VALUES ($1, $2, 3.5, -75.5)',
      [node, circuitId],
    );
  }
  for (const hwId of ALL_HW_IDS) {
    await dataSource.query('INSERT INTO devices (hw_id, device_type) VALUES ($1, $2)', [
      hwId,
      hwId === HW.T1 ? 'smac' : 'falcon',
    ]);
  }
  for (const [id, node, branch] of [
    [SET_A, NODE_1, 'A'],
    [SET_B, NODE_1, 'B'],
    [SET_C, NODE_2, null],
  ] as const) {
    await dataSource.query('INSERT INTO fuses_sets (id, node_id, set_id) VALUES ($1, $2, $3)', [
      id,
      node,
      branch,
    ]);
  }
  for (const [customId, setId, phase, hwId] of [
    [FUSE_AR, SET_A, 'R', HW.AR],
    [FUSE_AS, SET_A, 'S', HW.AS],
    [FUSE_BT, SET_B, 'T', HW.BT],
    [FUSE_BR, SET_B, 'R', null],
    [FUSE_2R, SET_C, 'R', HW.R2],
  ] as const) {
    await dataSource.query(
      'INSERT INTO fuses (custom_id, fuses_set_id, phase, current_hw_id) VALUES ($1, $2, $3, $4)',
      [customId, setId, phase, hwId],
    );
  }
  await dataSource.query(
    'INSERT INTO trafos (custom_id, node_id, rated_kva, current_hw_id) VALUES ($1, $2, 75, $3)',
    [TRAFO_1, NODE_1, HW.T1],
  );

  for (const [hwId, customId, hours] of FALCON_RECORDS) {
    await dataSource.query(
      'INSERT INTO falcon_values (hw_id, custom_id, recorded_at) VALUES ($1, $2, $3)',
      [hwId, customId, at(hours)],
    );
  }
  for (const [table, hours] of SMAC_RECORDS) {
    await dataSource.query(
      `INSERT INTO ${table} (hw_id, custom_id, recorded_at) VALUES ($1, $2, $3)`,
      [HW.T1, TRAFO_1, at(hours)],
    );
  }
  for (const [hwId, customId, type, time] of ALARMS) {
    await dataSource.query(
      `INSERT INTO alarms (hw_id, recorded_at, event_code, custom_id, event_type, alarm, value)
       VALUES ($1, $2, '131420', $3, $4, 'e2e', NULL)`,
      [hwId, local(time), customId, type],
    );
  }

  const hash = await bcrypt.hash(PASSWORD, 4);
  const accounts: Array<[keyof typeof USERS, string, string | null, Array<[string, string]>]> = [
    ['admin', 'Colbits administrator', null, []],
    ['node1', 'consultation user', NODE1_FULL_NAME, [['node', NODE_1]]],
    ['circuit1', 'consultation user', null, [['circuit', String(CIRCUIT_1)]]],
    ['deviceFuse', 'consultation user', null, [['device', FUSE_AR]]],
    ['deviceSmac', 'consultation user', null, [['device', HW.T1]]],
    ['noScope', 'consultation user', null, []],
    // Mixed: the whole circuit 2 plus one fuse (A-R) of node 1 in circuit 1.
    ['mixed', 'consultation user', null, [['circuit', String(CIRCUIT_2)], ['device', FUSE_AR]]],
  ];
  for (const [key, role, fullName, scopes] of accounts) {
    const [{ id }]: Array<{ id: number }> = await dataSource.query(
      `INSERT INTO users (username, password_hash, role, is_active, full_name)
       VALUES ($1, $2, $3, TRUE, $4) RETURNING id`,
      [USERS[key], hash, role, fullName],
    );
    userIds[key] = id;
    for (const [entityType, entityId] of scopes) {
      await dataSource.query(
        'INSERT INTO user_scopes (user_id, entity_type, entity_id) VALUES ($1, $2, $3)',
        [id, entityType, entityId],
      );
    }
  }
}

function query(overrides: Partial<FaultIndicatorsQuery> = {}): FaultIndicatorsQuery {
  return { from: FROM, to: TO, minDurationFilter: false, ...overrides };
}

/** [fuses_set_id, phases, duration_seconds, state] of every fault, oldest first. */
function faultsOf(report: HistoryReport): Array<[number, string[] | null, number, string]> {
  return [...report.indicators.longest_faults]
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .map((fault) => [fault.fuses_set_id, fault.phases, fault.duration_seconds, fault.state]);
}

describe('History report data (SCRUM-327 · F-76, F-78, F-80)', () => {
  let started: IsolatedApp | undefined;
  let reports: HistoryReportService;
  let scopes: ScopeService;

  const app = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app;
  };

  const build = async (
    user: keyof typeof USERS,
    overrides: Partial<FaultIndicatorsQuery> = {},
    now: Date = NOW,
  ): Promise<HistoryReport> => {
    const userId = userIds[user] as number;
    return reports.build(userId, await scopes.resolve(userId), query(overrides), now);
  };

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove, create: createFixtures });
    reports = app().get(HistoryReportService);
    scopes = app().get(ScopeService);
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, remove);
  });

  it('builds the exact faults, indicators and metadata of a node-level user', async () => {
    const report = await build('node1');

    expect(faultsOf(report)).toEqual([
      [SET_A, ['R', 'S'], 1800, 'RESOLVED'],
      [SET_B, ['T'], 600, 'RESOLVED'],
    ]);
    expect(report.indicators.total_faults).toBe(2);
    expect(report.indicators.duration).toEqual({ average_seconds: 1200, max_seconds: 1800 });
    expect(report.indicators.by_circuit.map((c) => [c.circuit_id, c.fault_count])).toEqual([
      [CIRCUIT_1, 2],
    ]);

    expect(report.metadata).toMatchObject({
      requested_by: NODE1_FULL_NAME,
      generated_at: '2026-12-09T10:00:00.000-05:00',
      timezone: 'America/Bogota',
      period: {
        from: '2025-04-01T00:00:00.000-05:00',
        to: '2025-04-02T00:00:00.000-05:00',
      },
      filter: null,
      grouping_window_minutes: app().get(FaultsService).getGroupingWindowMinutes(),
      minimum_duration_filter: {
        active: false,
        threshold_minutes: app().get(FaultsService).getMinDurationMinutes(),
      },
      row_definition: { provisional: true },
    });
    // 4 installed devices (B-R is not), missing 3 + 4 + 13 + 12 = 32 h of 96 h.
    expect(report.metadata.data_coverage).toMatchObject({
      percent: 66.7,
      devices: 4,
      window_seconds: 86_400,
      missing_seconds: 32 * 3600,
      provisional: true,
    });
  });

  it('gives a circuit-level user the same data and names an authorized filter', async () => {
    const report = await build('circuit1', { circuitId: CIRCUIT_1 });

    expect(report.metadata.requested_by).toBe(USERS.circuit1);
    expect(report.metadata.filter).toEqual({
      type: 'circuit',
      id: String(CIRCUIT_1),
      name: 'HRPE2E circuit 1',
    });
    expect(faultsOf(report)).toHaveLength(2);
    expect(report.metadata.data_coverage.percent).toBe(66.7);
  });

  it('restricts a single-fuse user to that fuse before grouping: faults, phases and coverage (F-08, F-10)', async () => {
    const report = await build('deviceFuse');

    // Only the A-R opening of the A fault: 10:00–10:20, phase R; nothing of A-S or set B.
    expect(faultsOf(report)).toEqual([[SET_A, ['R'], 1200, 'RESOLVED']]);
    expect(report.indicators.duration).toEqual({ average_seconds: 1200, max_seconds: 1200 });
    expect(report.indicators.node_ranking.map((n) => [n.node, n.fault_count])).toEqual([
      [NODE_1, 1],
    ]);
    // Only A-R counts: 3 h missing of 24 h.
    expect(report.metadata.data_coverage).toMatchObject({ percent: 87.5, devices: 1 });
  });

  it('gives a user assigned only a SMAC transformer no fault and only that transformer in coverage', async () => {
    const report = await build('deviceSmac');

    expect(report.indicators.total_faults).toBe(0);
    expect(report.indicators.longest_faults).toEqual([]);
    expect(report.indicators.by_substation).toEqual([]);
    // T1 only, records in three SMAC tables: 12 h missing of 24 h.
    expect(report.metadata.data_coverage).toMatchObject({ percent: 50, devices: 1 });
  });

  it('counts the silence from the last record until the end of a period that includes now', async () => {
    // now = 12 h into the period: end = now. Missing A-R 3 h, A-S 4 h, B-T 12 − 11 = 1 h,
    // T1 3 h (records after now are not read) → 11 h of 48 h.
    const report = await build('node1', {}, new Date(START_MS + 12 * HOUR));
    expect(report.metadata.data_coverage).toMatchObject({
      percent: 77.1,
      devices: 4,
      window_seconds: 12 * 3600,
      missing_seconds: 11 * 3600,
    });
  });

  it('reads another circuit only for an administrator, with its own data and name', async () => {
    const report = await build('admin', { circuitId: CIRCUIT_2 });

    expect(report.metadata.requested_by).toBe(USERS.admin);
    expect(report.metadata.filter).toEqual({
      type: 'circuit',
      id: String(CIRCUIT_2),
      name: 'HRPE2E circuit 2',
    });
    expect(faultsOf(report)).toEqual([[SET_C, ['R'], 2700, 'RESOLVED']]);
    // 2R: records every 8 h up to the end; the one after the end is not read.
    expect(report.metadata.data_coverage).toMatchObject({ percent: 100, devices: 1 });
  });

  it('names a node filter by its name for an administrator', async () => {
    const report = await build('admin', { nodeId: NODE_1 });
    expect(report.metadata.filter).toEqual({ type: 'node', id: NODE_1, name: NODE_1 });
    expect(faultsOf(report)).toHaveLength(2);
    expect(report.metadata.data_coverage.percent).toBe(66.7);
  });

  it.each([
    ['zone', { zoneId: 1 }, 'North Ring 01'],
    ['substation', { substationId: 1 }, 'S/E NORTE 1'],
  ] as const)('names an authorized %s filter after resolving it', async (type, filter, name) => {
    const report = await build('admin', filter);
    expect(report.metadata.filter).toEqual({ type, id: '1', name });
  });

  it.each([
    ['an unauthorized circuit', 'circuit1', { circuitId: CIRCUIT_2 }],
    ['an unauthorized node', 'deviceFuse', { nodeId: NODE_2 }],
    ['an unknown circuit', 'admin', { circuitId: UNKNOWN_CIRCUIT }],
    ['any filter without scope', 'noScope', { circuitId: CIRCUIT_1 }],
  ] as const)('answers %s with the same 404, never naming it', async (_label, user, filter) => {
    const error: unknown = await build(user, filter).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundException);
    const body = JSON.stringify((error as NotFoundException).getResponse());
    expect(body).toContain(SELECTION_NOT_FOUND);
    expect(body).not.toContain('HRPE2E circuit');
  });

  it('rejects more than one filter with 400', async () => {
    await expect(
      build('admin', { circuitId: CIRCUIT_1, nodeId: NODE_1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('combines a circuit and a device of another circuit without exposing the device neighbours', async () => {
    const report = await build('mixed');

    // Circuit 2: the C fault. Node 1: only the A-R opening (phase R, 10:00–10:20), never A-S or B.
    expect(faultsOf(report)).toEqual([
      [SET_C, ['R'], 2700, 'RESOLVED'],
      [SET_A, ['R'], 1200, 'RESOLVED'],
    ]);
    expect(report.indicators.duration).toEqual({ average_seconds: 1950, max_seconds: 2700 });
    expect(report.indicators.by_circuit.map((c) => [c.circuit_id, c.fault_count])).toEqual([
      [CIRCUIT_1, 1],
      [CIRCUIT_2, 1],
    ]);
    expect(report.indicators.by_substation.map((s) => [s.substation_id, s.fault_count])).toEqual([
      [1, 2],
    ]);
    expect(report.indicators.node_ranking.map((n) => [n.node, n.fault_count])).toEqual([
      [NODE_1, 1],
      [NODE_2, 1],
    ]);
    // Devices A-R (3 h missing) and 2R (0 h); A-S, B-T and T1 are not counted: 3 h of 48 h.
    expect(report.metadata.data_coverage).toMatchObject({
      percent: 93.8,
      devices: 2,
      missing_seconds: 3 * 3600,
    });

    // Filtering on the device's circuit keeps the device-level restriction.
    const circuit1 = await build('mixed', { circuitId: CIRCUIT_1 });
    expect(faultsOf(circuit1)).toEqual([[SET_A, ['R'], 1200, 'RESOLVED']]);
    expect(circuit1.metadata.data_coverage).toMatchObject({ percent: 87.5, devices: 1 });
  });

  it('gives an empty scope no fault and n/a coverage', async () => {
    const report = await build('noScope');
    expect(report.indicators.total_faults).toBe(0);
    expect(report.metadata.data_coverage).toMatchObject({ percent: null, devices: 0 });
  });

  it('keeps GET /faults/indicators unchanged: same indicators as the report for a node-level scope', async () => {
    const login = await request(app().getHttpServer())
      .post('/auth/login')
      .send({ username: USERS.circuit1, password: PASSWORD })
      .expect(200);
    const params = new URLSearchParams({
      from: FROM.toISOString(),
      to: TO.toISOString(),
      circuit_id: String(CIRCUIT_1),
    });
    const http = await request(app().getHttpServer())
      .get(`/faults/indicators?${params.toString()}`)
      .set('Authorization', `Bearer ${login.body.access_token as string}`)
      .expect(200);

    const report = await build('circuit1', { circuitId: CIRCUIT_1 });
    const { generated_at: _ignored, ...fromHttp } = http.body as FaultIndicatorsResponseDto;
    const { generated_at: _alsoIgnored, ...fromReport } = report.indicators;
    expect(fromHttp).toEqual(fromReport);
  });
});
