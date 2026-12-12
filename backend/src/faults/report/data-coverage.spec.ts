import {
  type CoverageDevice,
  type CoverageRecords,
  dataCoverage,
  deviceMissingMs,
} from './data-coverage';

const HOUR = 3_600_000;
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

const falcon = (rec?: CoverageRecords): CoverageDevice => ({
  kind: 'falcon',
  customId: 'F',
  records: rec,
});
const smac = (rec?: CoverageRecords): CoverageDevice => ({
  kind: 'smac',
  customId: 'S',
  records: rec,
});

const missingHours = (rec: CoverageRecords | undefined, thresholdHours: number) =>
  deviceMissingMs(rec, thresholdHours * HOUR, FROM.getTime(), END.getTime()) / HOUR;

describe('dataCoverage (SCRUM-327 · F-78, provisional definition)', () => {
  it('is 100 % for a device without gaps longer than its threshold', () => {
    const result = dataCoverage([falcon(records(0, 24))], THRESHOLDS, FROM, END);
    expect(result).toEqual({
      percent: 100,
      devices: 1,
      window_seconds: 86_400,
      missing_seconds: 0,
    });
  });

  it('counts only the part of a 12 h Falcon silence after its 9 h threshold (intermediate)', () => {
    const rec = records(0, 24, [[6, 18]]);
    expect(missingHours(rec, 9)).toBe(3);
    expect(dataCoverage([falcon(rec)], THRESHOLDS, FROM, END).percent).toBe(87.5);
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

  it('counts from the start of the window until the first record when none precedes it (initial)', () => {
    expect(missingHours(records(4, 24), 9)).toBe(4);
  });

  it('counts the silence from the last record plus its threshold until the end (final)', () => {
    // Last Falcon record at from + 2 h: covered until from + 11 h, missing the last 13 h.
    expect(missingHours(records(0, 2), 9)).toBe(13);
    expect(dataCoverage([falcon(records(0, 2))], THRESHOLDS, FROM, END).percent).toBe(45.8);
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

  it('is 0 % for a device without any record', () => {
    const result = dataCoverage([falcon()], THRESHOLDS, FROM, END);
    expect(result.percent).toBe(0);
    expect(result.missing_seconds).toBe(86_400);
  });

  it('applies each device its own threshold (Falcon 9 h, SMAC 3 h)', () => {
    // Same last record at from: Falcon misses 15 h, SMAC 21 h → 1 − 36/48.
    const result = dataCoverage(
      [falcon(records(0, 0)), smac(records(0, 0))],
      THRESHOLDS,
      FROM,
      END,
    );
    expect(result.percent).toBe(25);
    expect(result.devices).toBe(2);
    expect(result.missing_seconds).toBe(36 * 3600);
  });

  it('rounds the percentage to one decimal', () => {
    const result = dataCoverage(
      [falcon(records(0, 24)), smac(records(0, 0))],
      THRESHOLDS,
      FROM,
      END,
    );
    // 1 − 21/48 = 56.25 %.
    expect(result.percent).toBe(56.3);
  });

  it('is n/a without devices', () => {
    expect(dataCoverage([], THRESHOLDS, FROM, END)).toEqual({
      percent: null,
      devices: 0,
      window_seconds: 86_400,
      missing_seconds: 0,
    });
  });

  it('is n/a for an empty or future window (end ≤ from)', () => {
    expect(dataCoverage([falcon()], THRESHOLDS, FROM, FROM).percent).toBeNull();
    const future = dataCoverage([falcon()], THRESHOLDS, END, FROM);
    expect(future.percent).toBeNull();
    expect(future.window_seconds).toBe(0);
  });
});
