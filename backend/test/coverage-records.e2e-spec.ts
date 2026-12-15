import { DataSource } from 'typeorm';
import {
  COVERAGE_RECORDS_SQL,
  type CoverageRecordsRow,
} from '../src/faults/report/coverage-queries';
import {
  type CoverageDevice,
  dataCoverage,
} from '../src/faults/report/data-coverage';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';

// SCRUM-327 · F-78: COVERAGE_RECORDS_SQL against a real PostgreSQL database. The query reduces each
// device's records to slices one threshold wide (date_bin from from − threshold) before looking for
// gaps; these cases put records on, next to and across slice boundaries and check the exact first
// record, last record and gaps that consecutive records give.
//
// Window [from, from + 72 h]; Falcon threshold 9 h (slices start at from + 9k h), SMAC 3 h (from + 3k h).
// Records (hours after from; "+1ms" = one millisecond later) and expected rows:
//   MULTI     −1, 1, 40, 41                          gap 1→40 crosses three empty slices
//   BOUNDARY  0, 9, 18+1ms, 27+1ms, 36, 45−1ms, 54, 63, 72
//             gaps of exactly 9 h are not gaps; 9→18+1ms and 45−1ms→54 (9 h + 1 ms) are
//   PRE       −9 (= from − threshold, read), 2       gap −9→2
//   OLD       −9−1ms (older than from − threshold, not read), 5: initial inactivity
//   SILENT    0, 6                                    final inactivity
//   NONE      no record; LATE only after the end     no row
//   FALCON_4H every 4 h from 0 to 72                 no gap with the 9 h Falcon threshold
//   NEIGHBOUR every hour, not requested               never read, fills no gap
//   SMAC_4H   vc −4 (older than from − 3 h), vc every 4 h from 0 to 72: 18 gaps with the 3 h SMAC threshold
//   SMAC_3T   vc 0, 6, 12 · pw 2, 8, 14 · pf 4, 10 (no gap together, 6 h per table) · pf 20 ·
//             vc 21 and pw 21 (same instant) · pf 24.5 · vc 27.5 (exactly 3 h): gaps 14→20 and 21→24.5
//   SMAC_NEIGHBOUR every hour in all three tables, same node, not requested

const LABEL = 'SCRUM-327 coverage records';
const PREFIX = 'CVRE2E';
const HOUR = 3_600_000;
const FROM_MS = Date.parse('2025-05-01T00:00:00.000Z');
const END_MS = FROM_MS + 72 * HOUR;
const FALCON_SECONDS = 9 * 3600;
const SMAC_SECONDS = 3 * 3600;

const FUSE = {
  MULTI: 'CVRE2E0001-A-R',
  BOUNDARY: 'CVRE2E0001-A-S',
  PRE: 'CVRE2E0001-A-T',
  OLD: 'CVRE2E0001-B-R',
  SILENT: 'CVRE2E0001-B-S',
  NONE: 'CVRE2E0001-B-T',
  LATE: 'CVRE2E0001-C-R',
  FALCON_4H: 'CVRE2E0001-C-S',
  NEIGHBOUR: 'CVRE2E0001-C-T',
};
const TRAFO = {
  SMAC_4H: 'CVRE2E0001-T1-1',
  SMAC_3T: 'CVRE2E0002-T1-1',
  SMAC_NEIGHBOUR: 'CVRE2E0002-T2-1',
};
const REQUESTED_FUSES = Object.values(FUSE).filter((id) => id !== FUSE.NEIGHBOUR);
const REQUESTED_TRAFOS = [TRAFO.SMAC_4H, TRAFO.SMAC_3T];

type SmacTable = 'smac_vc_values' | 'smac_pw_values' | 'smac_pf_values';

const every = (step: number, last: number, first = 0): number[] =>
  Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, i) => (first + i * step) * HOUR);
const h = (hours: number, ms = 0): number => hours * HOUR + ms;

const FALCON_RECORDS: Record<string, number[]> = {
  [FUSE.MULTI]: [h(-1), h(1), h(40), h(41)],
  [FUSE.BOUNDARY]: [h(0), h(9), h(18, 1), h(27, 1), h(36), h(45, -1), h(54), h(63), h(72)],
  [FUSE.PRE]: [h(-9), h(2)],
  [FUSE.OLD]: [h(-9, -1), h(5)],
  [FUSE.SILENT]: [h(0), h(6)],
  [FUSE.LATE]: [h(72, 1)],
  [FUSE.FALCON_4H]: every(4, 72),
  [FUSE.NEIGHBOUR]: every(1, 80, -10),
};
const SMAC_RECORDS: Array<[string, SmacTable, number]> = [
  [TRAFO.SMAC_4H, 'smac_vc_values', h(-4)],
  ...every(4, 72).map((offset): [string, SmacTable, number] => [TRAFO.SMAC_4H, 'smac_vc_values', offset]),
  ...([
    ['smac_vc_values', 0],
    ['smac_vc_values', 6],
    ['smac_vc_values', 12],
    ['smac_pw_values', 2],
    ['smac_pw_values', 8],
    ['smac_pw_values', 14],
    ['smac_pf_values', 4],
    ['smac_pf_values', 10],
    ['smac_pf_values', 20],
    ['smac_vc_values', 21],
    ['smac_pw_values', 21],
    ['smac_pf_values', 24.5],
    ['smac_vc_values', 27.5],
  ] as const).map(([table, hours]): [string, SmacTable, number] => [TRAFO.SMAC_3T, table, h(hours)]),
  ...(['smac_vc_values', 'smac_pw_values', 'smac_pf_values'] as const).flatMap((table) =>
    every(1, 80, -10).map((offset): [string, SmacTable, number] => [TRAFO.SMAC_NEIGHBOUR, table, offset]),
  ),
];

const iso = (offset: number): string => new Date(FROM_MS + offset).toISOString();

async function removeFixture(dataSource: DataSource): Promise<void> {
  for (const table of [
    'falcon_values',
    'smac_vc_values',
    'smac_pw_values',
    'smac_pf_values',
    'last_falcon_values',
    'last_smac_vc_values',
    'last_smac_pw_values',
    'last_smac_pf_values',
  ]) {
    await dataSource.query(`DELETE FROM ${table} WHERE custom_id LIKE $1 OR hw_id LIKE $1`, [
      `${PREFIX}%`,
    ]);
  }
}

async function createFixture(dataSource: DataSource): Promise<void> {
  for (const [customId, offsets] of Object.entries(FALCON_RECORDS)) {
    for (const offset of offsets) {
      await dataSource.query(
        'INSERT INTO falcon_values (hw_id, custom_id, recorded_at) VALUES ($1, $2, $3)',
        [`${PREFIX}-HW-${customId}`, customId, iso(offset)],
      );
    }
  }
  for (const [customId, table, offset] of SMAC_RECORDS) {
    await dataSource.query(
      `INSERT INTO ${table} (hw_id, custom_id, recorded_at) VALUES ($1, $2, $3)`,
      [`${PREFIX}-HW-${customId}`, customId, iso(offset)],
    );
  }
}

interface Compact {
  first: number;
  last: number;
  gaps: Array<[number, number]>;
}

/** Rows of the query as offsets from `from` in milliseconds, keyed by kind:custom_id. */
function compact(rows: readonly CoverageRecordsRow[]): Record<string, Compact> {
  const offset = (instant: Date | string): number => new Date(instant).getTime() - FROM_MS;
  return Object.fromEntries(
    rows.map((row) => [
      `${row.kind}:${row.custom_id}`,
      {
        first: offset(row.first_at),
        last: offset(row.last_at),
        gaps: row.gaps.map(([previous, next]) => [offset(previous), offset(next)]),
      },
    ]),
  );
}

describe('Coverage records query (SCRUM-327 · F-78, threshold slices)', () => {
  let started: IsolatedApp | undefined;
  let rows: CoverageRecordsRow[] = [];

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove: removeFixture, create: createFixture });
    rows = await started.dataSource.query(COVERAGE_RECORDS_SQL, [
      REQUESTED_FUSES,
      [...new Set(REQUESTED_TRAFOS.map((id) => id.slice(0, 10)))],
      REQUESTED_TRAFOS,
      iso(0),
      iso(72 * HOUR),
      FALCON_SECONDS,
      SMAC_SECONDS,
    ]);
  });

  afterAll(async () => {
    await stopIsolatedApp(started, LABEL, removeFixture);
  });

  it('finds a gap that crosses several empty slices', () => {
    expect(compact(rows)[`falcon:${FUSE.MULTI}`]).toEqual({
      first: h(-1),
      last: h(41),
      gaps: [[h(1), h(40)]],
    });
  });

  it('treats a gap of exactly the threshold as no gap and one millisecond more as a gap, on and inside slice boundaries', () => {
    expect(compact(rows)[`falcon:${FUSE.BOUNDARY}`]).toEqual({
      first: h(0),
      last: h(72),
      gaps: [
        [h(9), h(18, 1)],
        [h(45, -1), h(54)],
      ],
    });
  });

  it('reads from from − threshold: initial inactivity with and without a record before the window', () => {
    const result = compact(rows);
    expect(result[`falcon:${FUSE.PRE}`]).toEqual({ first: h(-9), last: h(2), gaps: [[h(-9), h(2)]] });
    expect(result[`falcon:${FUSE.OLD}`]).toEqual({ first: h(5), last: h(5), gaps: [] });
  });

  it('keeps the last record for the final inactivity', () => {
    expect(compact(rows)[`falcon:${FUSE.SILENT}`]).toEqual({ first: h(0), last: h(6), gaps: [] });
  });

  it('returns no row for a device without records in the window', () => {
    const keys = Object.keys(compact(rows));
    expect(keys).not.toContain(`falcon:${FUSE.NONE}`);
    expect(keys).not.toContain(`falcon:${FUSE.LATE}`);
  });

  it('applies each kind its own threshold: the same 4-hour spacing is no gap for Falcon and a gap for SMAC', () => {
    const result = compact(rows);
    expect(result[`falcon:${FUSE.FALCON_4H}`]).toEqual({ first: h(0), last: h(72), gaps: [] });
    expect(result[`smac:${TRAFO.SMAC_4H}`]).toEqual({
      first: h(0),
      last: h(72),
      gaps: every(4, 68).map((offset): [number, number] => [offset, offset + 4 * HOUR]),
    });
  });

  it('merges the three SMAC tables into one sequence per transformer', () => {
    expect(compact(rows)[`smac:${TRAFO.SMAC_3T}`]).toEqual({
      first: h(0),
      last: h(27.5),
      gaps: [
        [h(14), h(20)],
        [h(21), h(24.5)],
      ],
    });
  });

  it('reads only the requested devices: neighbours on the same node neither appear nor fill gaps', () => {
    expect(Object.keys(compact(rows)).sort((a, b) => a.localeCompare(b))).toEqual(
      [
        `falcon:${FUSE.MULTI}`,
        `falcon:${FUSE.BOUNDARY}`,
        `falcon:${FUSE.PRE}`,
        `falcon:${FUSE.OLD}`,
        `falcon:${FUSE.SILENT}`,
        `falcon:${FUSE.FALCON_4H}`,
        `smac:${TRAFO.SMAC_4H}`,
        `smac:${TRAFO.SMAC_3T}`,
      ].sort((a, b) => a.localeCompare(b)),
    );
  });

  it('gives the expected coverage per kind, installed devices without records counting as fully missing', () => {
    const byKey = new Map(rows.map((row) => [`${row.kind}:${row.custom_id}`, row]));
    // What COVERAGE_DEVICES_SQL gives these devices: all installed and registered long ago; only OLD
    // (−9 h −1 ms) and SMAC_4H (vc −4 h) have a record before from − threshold. Every other device
    // has its first record at or before from, or none, so each counts over the whole window.
    const withEarlierRecord = new Set<string>([FUSE.OLD, TRAFO.SMAC_4H]);
    const base = (kind: CoverageDevice['kind'], customId: string): CoverageDevice => ({
      kind,
      customId,
      installed: true,
      createdAt: new Date('2020-01-01T00:00:00.000Z'),
      hasEarlierRecord: withEarlierRecord.has(customId),
    });
    const devices: CoverageDevice[] = [
      ...REQUESTED_FUSES.map((customId) => base('falcon', customId)),
      ...REQUESTED_TRAFOS.map((customId) => base('smac', customId)),
    ].map((device) => {
      const row = byKey.get(`${device.kind}:${device.customId}`);
      return row === undefined
        ? device
        : {
            ...device,
            records: {
              first: new Date(row.first_at),
              last: new Date(row.last_at),
              gaps: row.gaps.map(([previous, next]) => ({
                previous: new Date(previous),
                next: new Date(next),
              })),
            },
          };
    });

    // Missing hours, Falcon: MULTI 30 + 22, BOUNDARY 2 ms, PRE 2 + 61, OLD 5 + 58, SILENT 57,
    // NONE 72, LATE 72, FALCON_4H 0 = 379 h + 2 ms of 8 × 72 h → 34.2 %.
    // SMAC: SMAC_4H 18 × 1, SMAC_3T 3 + 0.5 + 41.5 = 63 h of 2 × 72 h → 56.3 %.
    const thresholds = { falcon: FALCON_SECONDS * 1000, smac: SMAC_SECONDS * 1000 };
    expect(dataCoverage(devices, thresholds, new Date(FROM_MS), new Date(END_MS))).toEqual({
      falcon: {
        percent: 34.2,
        devices: 8,
        expected_seconds: 8 * 72 * 3600,
        missing_seconds: 379 * 3600,
      },
      smac: {
        percent: 56.3,
        devices: 2,
        expected_seconds: 2 * 72 * 3600,
        missing_seconds: 63 * 3600,
      },
    });
  });
});
