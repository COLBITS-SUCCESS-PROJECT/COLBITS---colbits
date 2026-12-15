/**
 * SCRUM-327 · F-78, RF-INF-03: data coverage of a history report. Pure functions, no database.
 * Definition confirmed by Colbits on 2026-12-15 (docs/decisions/definiciones-reporte-exportacion.md,
 * DEC-EXP §1): time with data ÷ expected time, summed over the devices of the user scope, given
 * separately for Falcon (fuses) and SMAC (transformers).
 *
 * - Records are read by stable custom_id (F-75), so a hardware swap is not missing data; a SMAC
 *   record is a record in any of its three tables (TD-07).
 * - Each record at instant r covers [r, r + threshold], with the device's inactivity threshold
 *   (FALCON_INACTIVITY_HOURS, SMAC_INACTIVITY_HOURS, F-36/F-37): the same rule as the inactivity
 *   periods (device/inactivity-periods.ts, F-38/F-42), so a gap counts only above the threshold.
 * - The window of the report ends at min(to, now): a period that reaches the future is not charged.
 * - Each device counts only while it is in service (deviceWindow, DEC-EXP §1 table). There is no
 *   assignment history (DOC-03), so its start is deduced from its records:
 *   · a record before from − threshold: from the start of the window;
 *   · no earlier record, but records in [from − threshold, end]: from its first record;
 *   · never reported (installed, no record at all): from created_at, or the start of the window;
 *   · no longer installed (current_hw_id null): only with records in the read range, and up to its
 *     last record + threshold (it is taken as removed then).
 * - Missing time of a device = its window minus the union of its record intervals.
 * - percent = 100 × (1 − Σ missing / Σ expected), one decimal; null (N/D) when no device has an
 *   expected time (no device, or an empty window, e.g. a future range).
 *
 * Every missing instant of a window lies in exactly one of three places, so a device is fully
 * described by its first and last record in [from − threshold, end] and its gaps longer than the
 * threshold between consecutive records (CoverageRecords):
 * - initial: before the first record (the pre-window record, if any, is that first record);
 * - intermediate: inside a gap, after previous + threshold;
 * - final: after the last record + threshold.
 * A record older than from − threshold covers nothing of the window, so it is never needed: only
 * whether one exists (hasEarlierRecord).
 */

export type CoverageDeviceKind = 'falcon' | 'smac';

/** Gap between two consecutive records of a device, longer than its threshold. */
export interface CoverageGap {
  previous: Date;
  next: Date;
}

/** One device's records in [from − threshold, end], compacted (COVERAGE_RECORDS_SQL). */
export interface CoverageRecords {
  first: Date;
  last: Date;
  gaps: readonly CoverageGap[];
}

export interface CoverageDevice {
  kind: CoverageDeviceKind;
  customId: string;
  /** A device is assigned to the element now (current_hw_id set). */
  installed: boolean;
  /** created_at of the fuse or transformer: used only for a device that never reported. */
  createdAt: Date;
  /** It has a record before from − threshold. */
  hasEarlierRecord: boolean;
  /** undefined: no record in [from − threshold, end]. */
  records?: CoverageRecords;
}

export interface CoverageThresholdsMs {
  falcon: number;
  smac: number;
}

/** Coverage of one device kind. */
export interface KindCoverage {
  /** null = N/D (no device with expected time). */
  percent: number | null;
  /** Devices with an expected time in the window. */
  devices: number;
  expected_seconds: number;
  missing_seconds: number;
}

export interface DataCoverage {
  falcon: KindCoverage;
  smac: KindCoverage;
}

/** The part [start, end] of the window in which a device is expected to report, in epoch ms. */
export interface DeviceWindow {
  start: number;
  end: number;
}

/**
 * DEC-EXP §1: the part of [fromMs, endMs] in which the device counts, or null when it does not
 * count at all (removed without records, created after the window, or an empty window).
 */
export function deviceWindow(
  device: CoverageDevice,
  thresholdMs: number,
  fromMs: number,
  endMs: number,
): DeviceWindow | null {
  if (!device.installed && device.records === undefined) return null;

  let start: number;
  if (device.hasEarlierRecord) start = fromMs;
  else if (device.records !== undefined)
    start = Math.max(fromMs, device.records.first.getTime());
  else start = Math.max(fromMs, device.createdAt.getTime());

  const end =
    device.installed || device.records === undefined
      ? endMs
      : Math.min(endMs, device.records.last.getTime() + thresholdMs);

  return end > start ? { start, end } : null;
}

/** Missing milliseconds of one device in [fromMs, endMs] (fromMs < endMs). */
export function deviceMissingMs(
  records: CoverageRecords | undefined,
  thresholdMs: number,
  fromMs: number,
  endMs: number,
): number {
  if (records === undefined) return endMs - fromMs;

  const firstMs = records.first.getTime();
  const lastMs = records.last.getTime();

  const initial = clampedLength(fromMs, firstMs, fromMs, endMs);
  const intermediate = records.gaps.reduce(
    (total, gap) =>
      total +
      clampedLength(
        gap.previous.getTime() + thresholdMs,
        gap.next.getTime(),
        fromMs,
        endMs,
      ),
    0,
  );
  const final = clampedLength(lastMs + thresholdMs, endMs, fromMs, endMs);

  return initial + intermediate + final;
}

export function dataCoverage(
  devices: readonly CoverageDevice[],
  thresholds: CoverageThresholdsMs,
  from: Date,
  end: Date,
): DataCoverage {
  return {
    falcon: kindCoverage(devices, 'falcon', thresholds.falcon, from, end),
    smac: kindCoverage(devices, 'smac', thresholds.smac, from, end),
  };
}

function kindCoverage(
  devices: readonly CoverageDevice[],
  kind: CoverageDeviceKind,
  thresholdMs: number,
  from: Date,
  end: Date,
): KindCoverage {
  let counted = 0;
  let expectedMs = 0;
  let missingMs = 0;

  for (const device of devices) {
    if (device.kind !== kind) continue;
    const window = deviceWindow(device, thresholdMs, from.getTime(), end.getTime());
    if (window === null) continue;
    counted += 1;
    expectedMs += window.end - window.start;
    missingMs += deviceMissingMs(device.records, thresholdMs, window.start, window.end);
  }

  return {
    percent:
      expectedMs === 0
        ? null
        : Math.round((1 - missingMs / expectedMs) * 1000) / 10,
    devices: counted,
    expected_seconds: Math.floor(expectedMs / 1000),
    missing_seconds: Math.floor(missingMs / 1000),
  };
}

/** Length of [start, stop] ∩ [fromMs, endMs], 0 when empty. */
function clampedLength(
  start: number,
  stop: number,
  fromMs: number,
  endMs: number,
): number {
  return Math.max(0, Math.min(stop, endMs) - Math.max(start, fromMs));
}
