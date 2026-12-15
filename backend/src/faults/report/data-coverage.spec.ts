import {
  type CoverageDevice,
  type CoverageRecords,
  dataCoverage,
  deviceMissingMs,
  deviceWindow,
} from './data-coverage';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FROM = new Date('2026-11-10T05:00:00.000Z');
const END = new Date(FROM.getTime() + 24 * HOUR);
const THRESHOLDS = { falcon: 9 * HOUR, smac: 3 * HOUR };

const at = (hours: number): Date => new Date(FROM.getTime() + hours * HOUR);

function records(
  first: number,
  last: number,
  gaps: Array<[number, number]> = [],
): CoverageRecords {
  return {
    first: at(first),
    last: at(last),
    gaps: gaps.map(([previous, next]) => ({
      previous: at(previous),
      next: at(next),
    })),
  };
}

/** An installed device registered long ago that has reported before the window (row 1 of DEC-EXP §1). */
function device(
  kind: CoverageDevice['kind'],
  rec?: CoverageRecords,
  overrides: Partial<CoverageDevice> = {},
): CoverageDevice {
  return {
    kind,
    customId: kind === 'falcon' ? 'F' : 'S',
    installed: true,
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    hasEarlierRecord: true,
    records: rec,
    ...overrides,
  };
}
const falcon = (rec?: CoverageRecords, overrides?: Partial<CoverageDevice>) =>
  device('falcon', rec, overrides);
const smac = (rec?: CoverageRecords, overrides?: Partial<CoverageDevice>) =>
  device('smac', rec, overrides);

const missingHours = (rec: CoverageRecords | undefined, thresholdHours: number) =>
  deviceMissingMs(rec, thresholdHours * HOUR, FROM.getTime(), END.getTime()) / HOUR;

const windowHours = (dev: CoverageDevice) => {
  const window = deviceWindow(
    dev,
    THRESHOLDS[dev.kind],
    FROM.getTime(),
    END.getTime(),
  );
  return window === null
    ? null
    : [(window.start - FROM.getTime()) / HOUR, (window.end - FROM.getTime()) / HOUR];
};

describe('deviceMissingMs (SCRUM-327 · F-78, DEC-EXP §1)', () => {
  it('counts only the part of a 12 h Falcon silence after its 9 h threshold (intermediate)', () => {
    expect(missingHours(records(0, 24, [[6, 18]]), 9)).toBe(3);
  });

  it('adds every intermediate gap of the same device', () => {
    expect(missingHours(records(0, 24, [[1, 11], [12, 23]]), 9)).toBe(1 + 2);
  });

  it('uses a record before the window: it covers its threshold into the window (initial)', () => {
    // Last record 2 h before from: covered until from + 7 h, next record at from + 10 h.
    expect(missingHours(records(-2, 24, [[-2, 10]]), 9)).toBe(3);
    // A pre-window record whose threshold reaches past the next record leaves nothing missing.
    expect(missingHours(records(-2, 24), 9)).toBe(0);
  });

  it('counts from the start of the window until the first record (initial)', () => {
    expect(missingHours(records(4, 24), 9)).toBe(4);
  });

  it('counts the silence from the last record plus its threshold until the end (final)', () => {
    // Last Falcon record at from + 2 h: covered until from + 11 h, missing the last 13 h.
    expect(missingHours(records(0, 2), 9)).toBe(13);
    // A last record before the window whose threshold ends inside it.
    expect(missingHours(records(-1, -1), 9)).toBe(16);
  });

  it('combines initial, intermediate and final intervals of one device', () => {
    // SMAC threshold 3 h: initial 1 h, gap [3, 8] → 8 − 6 = 2 h, last 20 + 3 = 23 → final 1 h.
    expect(missingHours(records(1, 20, [[3, 8]]), 3)).toBe(1 + 2 + 1);
  });

  it('does not count a gap of exactly the threshold as missing', () => {
    expect(missingHours(records(0, 24, [[3, 12]]), 9)).toBe(0);
    expect(missingHours(records(0, 15), 9)).toBe(0);
  });
});

describe('deviceWindow (DEC-EXP §1: when each device counts)', () => {
  it('a device with a record before from − threshold counts from the start of the window', () => {
    expect(windowHours(falcon(records(4, 24)))).toEqual([0, 24]);
    // Silent through the whole window, but it was reporting before: all of it is missing.
    expect(windowHours(falcon(undefined))).toEqual([0, 24]);
  });

  it('a device without earlier records counts from its first record', () => {
    expect(windowHours(falcon(records(6, 24), { hasEarlierRecord: false }))).toEqual([6, 24]);
  });

  it('a first record inside the lookback (before from) still counts from the start of the window', () => {
    expect(windowHours(falcon(records(-2, 24), { hasEarlierRecord: false }))).toEqual([0, 24]);
  });

  it('a device that never reported counts from its registration, or from the start of the window', () => {
    const never = { hasEarlierRecord: false };
    expect(windowHours(falcon(undefined, { ...never, createdAt: at(10) }))).toEqual([10, 24]);
    expect(windowHours(falcon(undefined, { ...never, createdAt: at(-100) }))).toEqual([0, 24]);
    // Registered after the window: it does not count.
    expect(windowHours(falcon(undefined, { ...never, createdAt: at(30) }))).toBeNull();
  });

  it('a removed device counts up to its last record plus the threshold, and only with records', () => {
    // Last record at from + 5 h, Falcon threshold 9 h: until from + 14 h.
    expect(windowHours(falcon(records(0, 5), { installed: false }))).toEqual([0, 14]);
    // Last SMAC record at from + 22 h: + 3 h passes the end of the window.
    expect(windowHours(smac(records(0, 22), { installed: false }))).toEqual([0, 24]);
    // Removed and without records in the read range: it does not count.
    expect(windowHours(falcon(undefined, { installed: false }))).toBeNull();
  });

  it('a removed device without earlier records counts from its first to its last record + threshold', () => {
    expect(
      windowHours(falcon(records(3, 4), { installed: false, hasEarlierRecord: false })),
    ).toEqual([3, 13]);
  });

  it('an empty window (end ≤ from) never counts', () => {
    expect(
      deviceWindow(falcon(records(0, 24)), 9 * HOUR, FROM.getTime(), FROM.getTime()),
    ).toBeNull();
  });
});

describe('dataCoverage (SCRUM-327 · F-78, RF-INF-03, DEC-EXP §1)', () => {
  it('is 100 % for a device without gaps longer than its threshold', () => {
    expect(dataCoverage([falcon(records(0, 24))], THRESHOLDS, FROM, END)).toEqual({
      falcon: {
        percent: 100,
        devices: 1,
        expected_seconds: 86_400,
        missing_seconds: 0,
      },
      smac: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
    });
  });

  it('gives Falcon and SMAC separately, each with its own threshold', () => {
    // Same last record at from: Falcon misses 15 h of 24, SMAC 21 h of 24.
    const result = dataCoverage(
      [falcon(records(0, 0)), smac(records(0, 0))],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.falcon).toEqual({
      percent: 37.5,
      devices: 1,
      expected_seconds: 24 * 3600,
      missing_seconds: 15 * 3600,
    });
    expect(result.smac).toEqual({
      percent: 12.5,
      devices: 1,
      expected_seconds: 24 * 3600,
      missing_seconds: 21 * 3600,
    });
  });

  it('matches the Colbits example: 10 Falcon for 30 days, one off for 15 days → 95 %', () => {
    const from = FROM;
    const end = new Date(from.getTime() + 30 * DAY);
    const reporting: CoverageRecords = { first: from, last: end, gaps: [] };
    // Off 15 days: its last record is 15 days + 9 h before the end, so 15 days are missing.
    const off: CoverageRecords = {
      first: from,
      last: new Date(end.getTime() - 15 * DAY - THRESHOLDS.falcon),
      gaps: [],
    };
    const devices = [
      ...Array.from({ length: 9 }, () => falcon(reporting)),
      falcon(off),
    ];
    expect(dataCoverage(devices, THRESHOLDS, from, end).falcon.percent).toBe(95);
  });

  it('does not charge a device installed during the window for the time before it', () => {
    // A Falcon that starts reporting at from + 12 h and keeps reporting: 100 %, not 50 %.
    const result = dataCoverage(
      [falcon(records(12, 24), { hasEarlierRecord: false })],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.falcon).toMatchObject({
      percent: 100,
      expected_seconds: 12 * 3600,
    });
  });

  it('weighs each device by its own expected time', () => {
    // A: 24 h, all present. B: counts from its only record at from + 12 h, covered until
    // from + 21 h (12 + 9): 3 h missing of 12. Total 1 − 3/36 = 91.7 %.
    const result = dataCoverage(
      [
        falcon(records(0, 24)),
        falcon(records(12, 12), { hasEarlierRecord: false }),
      ],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.falcon).toEqual({
      percent: 91.7,
      devices: 2,
      expected_seconds: 36 * 3600,
      missing_seconds: 3 * 3600,
    });
  });

  it('is 0 % for an installed device that never reported since its registration', () => {
    const result = dataCoverage(
      [falcon(undefined, { hasEarlierRecord: false, createdAt: at(18) })],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.falcon).toEqual({
      percent: 0,
      devices: 1,
      expected_seconds: 6 * 3600,
      missing_seconds: 6 * 3600,
    });
  });

  it('leaves out a removed device without records', () => {
    const result = dataCoverage(
      [falcon(records(0, 24)), falcon(undefined, { installed: false })],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.falcon).toMatchObject({ percent: 100, devices: 1 });
  });

  it('rounds the percentage to one decimal', () => {
    // 1 − 21/48 = 56.25 %.
    const result = dataCoverage(
      [smac(records(0, 24)), smac(records(0, 0))],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.smac.percent).toBe(56.3);
  });

  it('is N/D without devices', () => {
    const none = { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 };
    expect(dataCoverage([], THRESHOLDS, FROM, END)).toEqual({ falcon: none, smac: none });
  });

  it('is N/D for an empty or future window (end ≤ from)', () => {
    expect(dataCoverage([falcon()], THRESHOLDS, FROM, FROM).falcon.percent).toBeNull();
    const future = dataCoverage([falcon(), smac()], THRESHOLDS, END, FROM);
    expect(future.falcon.percent).toBeNull();
    expect(future.smac.percent).toBeNull();
    expect(future.falcon.devices).toBe(0);
  });
});
