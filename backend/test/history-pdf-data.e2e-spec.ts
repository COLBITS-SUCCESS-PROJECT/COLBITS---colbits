import { BadRequestException, NotFoundException } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type { FaultIndicatorsQuery } from '../src/faults/fault-indicators.service';
import { HistoryReportService } from '../src/faults/report/history-report.service';
import type { PdfReportData } from '../src/faults/report/pdf-report-data';
import { DAY_MS, MAX_RANGE_DAYS } from '../src/history/history-params';
import { HistoryService } from '../src/history/history.service';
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
  FUSE_AR,
  HOUR,
  NODE_1,
  NODE_2,
  NOW,
  PASSWORD,
  removeHistoryReportFixture,
  START_MS,
  TO,
  userIds,
  USERS,
} from './support/history-report-fixture';

// SCRUM-329 · US26 (F-77, F-79, F-80): the shared PDF report data against a real PostgreSQL
// database. Base fixture: test/support/history-report-fixture.ts (fuse faults A 10:00 R+S, B 14:00 T
// on node 1 / circuit 1; C 08:00 R on node 2 / circuit 2). Added here: loss-of-voltage alarms
// (13xx21) on the edges of the period, which only the charts count.

const LABEL = 'SCRUM-329 PDF report data';
const NO_VOLTAGE_CODE = '131421';

// [hwId, fuse, SET or CLEAR, instant]
const VOLTAGE_ALARMS: ReadonlyArray<
  readonly [string, string, 'SET' | 'CLEAR', number]
> = [
  // A-R: a start exactly at `from` (in), another 1 ms after the inclusive `to` (out).
  ['HRPE2E-FAL-AR', FUSE_AR, 'SET', START_MS],
  ['HRPE2E-FAL-AR', FUSE_AR, 'CLEAR', START_MS + HOUR],
  ['HRPE2E-FAL-AR', FUSE_AR, 'SET', TO.getTime() + 1],
  // A-S: already lost 1 ms before `from` (not a start in the period), then a new start at 13:00.
  ['HRPE2E-FAL-AS', `${NODE_1}-A-S`, 'SET', START_MS - 1],
  ['HRPE2E-FAL-AS', `${NODE_1}-A-S`, 'CLEAR', START_MS + 2 * HOUR],
  ['HRPE2E-FAL-AS', `${NODE_1}-A-S`, 'SET', START_MS + 13 * HOUR],
  ['HRPE2E-FAL-AS', `${NODE_1}-A-S`, 'CLEAR', START_MS + 13.5 * HOUR],
  // B-T: a start exactly at the inclusive `to` (in).
  ['HRPE2E-FAL-BT', `${NODE_1}-B-T`, 'SET', TO.getTime()],
  // Node 2 (circuit 2): a start at 15:00.
  ['HRPE2E-FAL-2R', `${NODE_2}-R`, 'SET', START_MS + 15 * HOUR],
];

async function createFixture(dataSource: DataSource): Promise<void> {
  await createHistoryReportFixture(dataSource);
  for (const [hwId, customId, type, instant] of VOLTAGE_ALARMS) {
    await dataSource.query(
      `INSERT INTO alarms (hw_id, recorded_at, event_code, custom_id, event_type, alarm, value)
       VALUES ($1, $2, $3, $4, $5, 'e2e', NULL)`,
      [hwId, new Date(instant).toISOString(), NO_VOLTAGE_CODE, customId, type],
    );
  }
}

function query(
  overrides: Partial<FaultIndicatorsQuery> = {},
): FaultIndicatorsQuery {
  return { from: FROM, to: TO, minDurationFilter: false, ...overrides };
}

const NONE = { single_phase: 0, two_phase: 0, three_phase: 0, unclassified: 0 };

/** [fuse_faults, voltage_alarms, is_partial] per bucket. */
function seriesOf(data: PdfReportData): Array<[number, number, boolean]> {
  return data.charts.series.map((b) => [
    b.fuse_faults,
    b.voltage_alarms,
    b.is_partial,
  ]);
}

describe('History PDF report data (SCRUM-329 · F-77, F-79, F-80)', () => {
  let started: IsolatedApp | undefined;
  let reports: HistoryReportService;
  let scopes: ScopeService;

  const app = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.app;
  };

  const pdfData = async (
    user: keyof typeof USERS,
    overrides: Partial<FaultIndicatorsQuery> = {},
    now: Date = NOW,
  ): Promise<PdfReportData> => {
    const userId = userIds[user] as number;
    return reports.buildPdfData(
      userId,
      await scopes.resolve(userId),
      query(overrides),
      now,
    );
  };

  const getHistory = async (
    user: keyof typeof USERS,
    params: Record<string, string>,
  ) => {
    const login = await request(app().getHttpServer())
      .post('/auth/login')
      .send({ username: USERS[user], password: PASSWORD })
      .expect(200);
    return request(app().getHttpServer())
      .get(`/history?${new URLSearchParams(params).toString()}`)
      .set('Authorization', `Bearer ${login.body.access_token as string}`);
  };

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, {
      remove: removeHistoryReportFixture,
      create: createFixture,
    });
    reports = app().get(HistoryReportService);
    scopes = app().get(ScopeService);
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, removeHistoryReportFixture);
  });

  it('gives a node-level user the charts of its node, counting starts in [from, to + 1 ms)', async () => {
    const data = await pdfData('node1');

    // Faults A and B; voltage starts A-R at from, A-S at 13:00, B-T at the inclusive to.
    expect(data.charts.totals).toEqual({ fuse_faults: 2, voltage_alarms: 3 });
    expect(data.charts.phase_distribution).toEqual({
      ...NONE,
      single_phase: 1,
      two_phase: 1,
    });
    // The inclusive end is a midnight: its instant falls in a second, partial day.
    expect(data.charts.interval).toBe('day');
    expect(seriesOf(data)).toEqual([
      [2, 2, false],
      [0, 1, true],
    ]);
    expect(data.charts.rules).toMatchObject({
      counting: 'started',
      period: {
        from: '2025-04-01T00:00:00.000-05:00',
        to: '2025-04-02T00:00:00.001-05:00',
        to_inclusive: false,
      },
      minimum_duration_filter_applied: false,
    });
    expect(data.indicators.rules).toMatchObject({
      counting: 'overlapping',
      period: { ...data.metadata.period, to_inclusive: true },
    });
  });

  it('excludes the instant after a frontend-style end (23:59:59.999): one whole day', async () => {
    const data = await pdfData('node1', { to: new Date(TO.getTime() - 1) });

    expect(data.charts.totals).toEqual({ fuse_faults: 2, voltage_alarms: 2 });
    expect(seriesOf(data)).toEqual([[2, 2, false]]);
    expect(data.charts.rules.period.to).toBe('2025-04-02T00:00:00.000-05:00');
  });

  it('gives exactly the figures of GET /history for the same selection and half-open range', async () => {
    const data = await pdfData('circuit1', { circuitId: CIRCUIT_1 });
    const http = await getHistory('circuit1', {
      from: FROM.toISOString(),
      to: new Date(TO.getTime() + 1).toISOString(),
      circuit_id: String(CIRCUIT_1),
    });
    expect(http.status).toBe(200);

    expect(data.charts.interval).toBe(http.body.interval);
    expect(data.charts.totals).toEqual(http.body.totals);
    expect(data.charts.series).toEqual(http.body.series);
    expect(data.charts.phase_distribution).toEqual(
      http.body.phase_distribution,
    );
  });

  it('applies the minimum-duration filter to the charts as GET /history does, voltage alarms untouched (F-54)', async () => {
    // Node 1: fault A lasts 30 min (10:00-10:30, two-phase), fault B 10 min (14:00-14:10, single-phase).
    const data = await pdfData('node1', {
      minDurationFilter: true,
      minDurationMinutes: 15,
    });
    const http = await getHistory('node1', {
      from: FROM.toISOString(),
      to: new Date(TO.getTime() + 1).toISOString(),
      min_duration_filter: 'true',
      min_duration_minutes: '15',
    });
    expect(http.status).toBe(200);

    expect(data.charts.totals).toEqual({ fuse_faults: 1, voltage_alarms: 3 });
    expect(data.charts.phase_distribution).toEqual({ ...NONE, two_phase: 1 });
    expect(data.charts.totals).toEqual(http.body.totals);
    expect(data.charts.series).toEqual(http.body.series);
    expect(data.charts.phase_distribution).toEqual(
      http.body.phase_distribution,
    );
    expect(data.charts.rules.minimum_duration_filter_applied).toBe(true);
    expect(data.indicators.rules.minimum_duration_filter_applied).toBe(true);
  });

  it('keeps the indicators exactly as the CSV/XLSX report data builds them', async () => {
    const data = await pdfData('node1');
    const report = await reports.build(
      userIds.node1 as number,
      await scopes.resolve(userIds.node1 as number),
      query(),
      NOW,
    );

    expect(data.metadata).toEqual(report.metadata);
    expect(data.indicators).toMatchObject({
      total_faults: report.indicators.total_faults,
      duration: report.indicators.duration,
      by_substation: report.indicators.by_substation,
      by_circuit: report.indicators.by_circuit,
      node_ranking: { rows: report.indicators.node_ranking, total: 1 },
      longest_faults: { rows: report.indicators.longest_faults, total: 2 },
    });
  });

  it('restricts a single-fuse user’s charts to that fuse: its faults, phases and voltage alarms (F-08, F-10)', async () => {
    const data = await pdfData('deviceFuse');

    // Only the A-R opening of fault A (phase R) and the A-R voltage start at from;
    // nothing of A-S, B-T or node 2.
    expect(data.charts.totals).toEqual({ fuse_faults: 1, voltage_alarms: 1 });
    expect(data.charts.phase_distribution).toEqual({
      ...NONE,
      single_phase: 1,
    });
    expect(seriesOf(data)).toEqual([
      [1, 1, false],
      [0, 0, true],
    ]);
  });

  it('gives a user assigned only a SMAC transformer no fuse fault and no voltage alarm in the charts', async () => {
    // Loss-of-voltage alarms are Falcon fuse alarms, read through the same authorized fuses as the
    // faults: a transformer-only scope authorizes no fuse.
    const data = await pdfData('deviceSmac');

    expect(data.charts.totals).toEqual({ fuse_faults: 0, voltage_alarms: 0 });
    expect(data.charts.phase_distribution).toEqual(NONE);
    expect(seriesOf(data)).toEqual([
      [0, 0, false],
      [0, 0, true],
    ]);
  });

  it('combines a circuit and a device of another circuit without the device neighbours', async () => {
    const data = await pdfData('mixed');

    // Circuit 2: fault C and the 2R voltage start. Node 1: only A-R (fault A as R, voltage at from).
    expect(data.charts.totals).toEqual({ fuse_faults: 2, voltage_alarms: 2 });
    expect(data.charts.phase_distribution).toEqual({
      ...NONE,
      single_phase: 2,
    });

    const circuit1 = await pdfData('mixed', { circuitId: CIRCUIT_1 });
    expect(circuit1.charts.totals).toEqual({
      fuse_faults: 1,
      voltage_alarms: 1,
    });
  });

  it('reads another circuit only for an administrator', async () => {
    const data = await pdfData('admin', { circuitId: CIRCUIT_2 });

    expect(data.charts.totals).toEqual({ fuse_faults: 1, voltage_alarms: 1 });
    expect(data.charts.phase_distribution).toEqual({
      ...NONE,
      single_phase: 1,
    });
  });

  it('gives an empty scope empty charts', async () => {
    const data = await pdfData('noScope');
    expect(data.charts.totals).toEqual({ fuse_faults: 0, voltage_alarms: 0 });
  });

  it.each([
    ['an unauthorized circuit', 'circuit1', { circuitId: CIRCUIT_2 }],
    ['an unauthorized node', 'deviceFuse', { nodeId: NODE_2 }],
    ['any filter without scope', 'noScope', { circuitId: CIRCUIT_1 }],
  ] as const)(
    'answers %s with 404 before reading any chart',
    async (_label, user, filter) => {
      const history = jest.spyOn(app().get(HistoryService), 'history');
      history.mockClear();

      await expect(pdfData(user, filter)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(history).not.toHaveBeenCalled();
      history.mockRestore();
    },
  );

  it('rejects more than one filter with 400', async () => {
    await expect(
      pdfData('admin', { circuitId: CIRCUIT_1, nodeId: NODE_1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gives identical data for the same past range, apart from the generation time (F-79)', async () => {
    const first = await pdfData('node1', {}, NOW);
    const again = await pdfData('node1', {}, NOW);
    const later = await pdfData('node1', {}, new Date(NOW.getTime() + DAY_MS));

    expect(again).toEqual(first);
    const { generated_at: _first, ...firstMetadata } = first.metadata;
    const { generated_at: _later, ...laterMetadata } = later.metadata;
    expect(laterMetadata).toEqual(firstMetadata);
    expect(later.indicators).toEqual(first.indicators);
    expect(later.charts).toEqual(first.charts);
  });

  it('turns the longest frontend range (366 whole days) into a range GET /history accepts, with its figures', async () => {
    const to = new Date(START_MS + MAX_RANGE_DAYS * DAY_MS - 1);
    const data = await pdfData('node1', { to });
    const http = await getHistory('node1', {
      from: FROM.toISOString(),
      to: new Date(to.getTime() + 1).toISOString(),
    });
    expect(http.status).toBe(200);

    expect(data.charts.interval).toBe('week');
    // The A-R start 1 ms after the first day is now inside the period too.
    expect(data.charts.totals).toEqual({ fuse_faults: 2, voltage_alarms: 4 });
    expect(data.charts.totals).toEqual(http.body.totals);
    expect(data.charts.series).toEqual(http.body.series);
  });

  it('reads 1 ms beyond what GET /history accepts for an inclusive range of exactly 366 days (API clients only)', async () => {
    const to = new Date(START_MS + MAX_RANGE_DAYS * DAY_MS);
    const data = await pdfData('node1', { to });
    const http = await getHistory('node1', {
      from: FROM.toISOString(),
      to: new Date(to.getTime() + 1).toISOString(),
    });

    expect(data.charts.totals).toEqual({ fuse_faults: 2, voltage_alarms: 4 });
    expect(http.status).toBe(400);
  });
});
