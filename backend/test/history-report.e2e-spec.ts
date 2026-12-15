import { NotFoundException, BadRequestException } from '@nestjs/common';
import request from 'supertest';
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
import {
  CIRCUIT_1,
  CIRCUIT_2,
  createHistoryReportFixture,
  FROM,
  HOUR,
  NODE1_FULL_NAME,
  NODE_1,
  NODE_2,
  NOW,
  PASSWORD,
  removeHistoryReportFixture,
  SELECTION_NOT_FOUND,
  SET_A,
  SET_B,
  SET_C,
  START_MS,
  TO,
  UNKNOWN_CIRCUIT,
  userIds,
  USERS,
} from './support/history-report-fixture';

// SCRUM-327 · US25 (F-76, F-78, F-80): history report data (faults, metadata, coverage) against a
// real PostgreSQL database, through the Nest container. Fixture and expected values:
// test/support/history-report-fixture.ts.

const LABEL = 'SCRUM-327 history report';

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
    started = await startIsolatedApp(LABEL, {
      remove: removeHistoryReportFixture,
      create: createHistoryReportFixture,
    });
    reports = app().get(HistoryReportService);
    scopes = app().get(ScopeService);
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, removeHistoryReportFixture);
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
    });
    expect(report.metadata.row_definition).not.toHaveProperty('provisional');
    // Falcon A-R, A-S, B-T (B-R is removed, without records): 3 + 0 + 13 = 16 h of 24 + 20 + 24 h.
    // SMAC T1: 12 h of 24 h. Read from the database by COVERAGE_DEVICES_SQL (DEC-EXP §1).
    expect(report.metadata.data_coverage).toMatchObject({
      falcon: {
        percent: 76.5,
        devices: 3,
        expected_seconds: 68 * 3600,
        missing_seconds: 16 * 3600,
      },
      smac: {
        percent: 50,
        devices: 1,
        expected_seconds: 24 * 3600,
        missing_seconds: 12 * 3600,
      },
    });
    expect(report.metadata.data_coverage).not.toHaveProperty('provisional');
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
    expect(report.metadata.data_coverage.falcon.percent).toBe(76.5);
    expect(report.metadata.data_coverage.smac.percent).toBe(50);
  });

  it('restricts a single-fuse user to that fuse before grouping: faults, phases and coverage (F-08, F-10)', async () => {
    const report = await build('deviceFuse');

    // Only the A-R opening of the A fault: 10:00–10:20, phase R; nothing of A-S or set B.
    expect(faultsOf(report)).toEqual([[SET_A, ['R'], 1200, 'RESOLVED']]);
    expect(report.indicators.duration).toEqual({ average_seconds: 1200, max_seconds: 1200 });
    expect(report.indicators.node_ranking.map((n) => [n.node, n.fault_count])).toEqual([
      [NODE_1, 1],
    ]);
    // Only A-R counts: 3 h missing of 24 h; no transformer is authorized.
    expect(report.metadata.data_coverage).toMatchObject({
      falcon: { percent: 87.5, devices: 1 },
      smac: { percent: null, devices: 0 },
    });
  });

  it('gives a user assigned only a SMAC transformer no fault and only that transformer in coverage', async () => {
    const report = await build('deviceSmac');

    expect(report.indicators.total_faults).toBe(0);
    expect(report.indicators.longest_faults).toEqual([]);
    expect(report.indicators.by_substation).toEqual([]);
    // T1 only, records in three SMAC tables: 12 h missing of 24 h; no fuse is authorized.
    expect(report.metadata.data_coverage).toMatchObject({
      falcon: { percent: null, devices: 0 },
      smac: { percent: 50, devices: 1 },
    });
  });

  it('counts the silence from the last record until the end of a period that includes now', async () => {
    // now = 12 h into the period: end = now; records after now are not read.
    // Falcon: A-R 3 h of 12, A-S 0 h of 8 (from its first record at 4 h), B-T 12 − 11 = 1 h of 12
    // → 4 h of 32 h. SMAC T1: 3 h of 12 h.
    const report = await build('node1', {}, new Date(START_MS + 12 * HOUR));
    expect(report.metadata.data_coverage).toMatchObject({
      falcon: {
        percent: 87.5,
        devices: 3,
        expected_seconds: 32 * 3600,
        missing_seconds: 4 * 3600,
      },
      smac: {
        percent: 75,
        devices: 1,
        expected_seconds: 12 * 3600,
        missing_seconds: 3 * 3600,
      },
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
    // 2R: records every 8 h up to the end; the one after the end is not read. No transformer.
    expect(report.metadata.data_coverage).toMatchObject({
      falcon: { percent: 100, devices: 1 },
      smac: { percent: null, devices: 0 },
    });
  });

  it('names a node filter by its name for an administrator', async () => {
    const report = await build('admin', { nodeId: NODE_1 });
    expect(report.metadata.filter).toEqual({ type: 'node', id: NODE_1, name: NODE_1 });
    expect(faultsOf(report)).toHaveLength(2);
    expect(report.metadata.data_coverage.falcon.percent).toBe(76.5);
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
      falcon: { percent: 93.8, devices: 2, missing_seconds: 3 * 3600 },
      smac: { percent: null, devices: 0 },
    });

    // Filtering on the device's circuit keeps the device-level restriction.
    const circuit1 = await build('mixed', { circuitId: CIRCUIT_1 });
    expect(faultsOf(circuit1)).toEqual([[SET_A, ['R'], 1200, 'RESOLVED']]);
    expect(circuit1.metadata.data_coverage.falcon).toMatchObject({ percent: 87.5, devices: 1 });
  });

  it('gives an empty scope no fault and n/a coverage', async () => {
    const report = await build('noScope');
    expect(report.indicators.total_faults).toBe(0);
    expect(report.metadata.data_coverage).toMatchObject({ falcon: { percent: null, devices: 0 }, smac: { percent: null, devices: 0 } });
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
