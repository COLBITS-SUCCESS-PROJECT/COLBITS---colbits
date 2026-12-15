import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';

// SCRUM-327 · US25: shared fixture of the history report and history export e2e tests
// (history-report.e2e-spec.ts, history-exports.e2e-spec.ts). Isolated database only.
//
// Fixture (own network, prefix HRPE2E), period 2025-04-01 00:00 to 2025-04-02 00:00 Bogotá:
//   circuit 1 · node 1: fuse set A (fuses A-R, A-S), fuse set B (B-T installed, B-R not
//                       installed), transformer T1 (SMAC)
//   circuit 2 · node 2: fuse set C (fuse 2R)
// Faults (FUSE_OPENING 131420): A: R 10:00–10:20 + S 10:02–10:30 (one fault, R+S, 30 min);
//   B: T 14:00–14:10 (10 min); C: R 08:00–08:45 (45 min).
// Records, hours after the start (Falcon threshold 9 h, SMAC 3 h) and expected missing time
// (DEC-EXP §1: no device has a record before from − threshold, so each one counts from its first
// record, or from the start when that record is before it):
//   A-R  −2 (old hardware), 10, 18     → 3 h of 24 (pre-window record covers to 7 h; next at 10 h)
//   A-S   4, 12, 20                    → 0 h of 20 (counts from its first record at 4 h)
//   B-T   0, 2                         → 13 h of 24 (silent from 2 + 9 = 11 h to the end)
//   T1    vc 0, vc 6, pw 8, pf 10, vc 22 → 12 h of 24 (gaps 6→3 h and 12→9 h; three SMAC tables)
//   2R    0, 8, 16, 24, 30 (after the end) → 0 h of 24
//   B-R   removed (current_hw_id NULL) and without records: never counted
// Node 1, Falcon: 16 h missing of 68 h → 76.5 %; SMAC: 12 h of 24 h → 50 %.

export const PASSWORD = randomBytes(18).toString('base64url');
const PREFIX = 'HRPE2E';

export const CIRCUIT_1 = 996_901;
export const CIRCUIT_2 = 996_902;
export const UNKNOWN_CIRCUIT = 996_999;
export const SET_A = 996_001;
export const SET_B = 996_002;
export const SET_C = 996_003;

export const NODE_1 = 'HRPE2E0001';
export const NODE_2 = 'HRPE2E0002';
const FIXTURE_NODES = [NODE_1, NODE_2];

export const FUSE_AR = `${NODE_1}-A-R`;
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

export const USERS = {
  admin: 'history-report-e2e-admin@test.local',
  node1: 'history-report-e2e-node1@test.local',
  circuit1: 'history-report-e2e-circuit1@test.local',
  deviceFuse: 'history-report-e2e-device-fuse@test.local',
  deviceSmac: 'history-report-e2e-device-smac@test.local',
  noScope: 'history-report-e2e-no-scope@test.local',
  mixed: 'history-report-e2e-mixed@test.local',
};
export const NODE1_FULL_NAME = 'Ana María Pérez';

export const START_MS = Date.parse('2025-04-01T00:00:00-05:00');
export const HOUR = 3_600_000;
export const FROM = new Date(START_MS);
export const TO = new Date(START_MS + 24 * HOUR);
export const NOW = new Date('2026-12-09T15:00:00.000Z');
export const SELECTION_NOT_FOUND = 'Selected scope element not found';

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

export async function removeHistoryReportFixture(dataSource: DataSource): Promise<void> {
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

export const userIds: Partial<Record<keyof typeof USERS, number>> = {};

export async function createHistoryReportFixture(dataSource: DataSource): Promise<void> {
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
