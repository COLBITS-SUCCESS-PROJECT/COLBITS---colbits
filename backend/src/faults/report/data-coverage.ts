/**
 * SCRUM-327 · F-78: data coverage of a history report. Pure functions, no database.
 *
 * PROVISIONAL definition (pending PO confirmation, Paola): device-time availability.
 * - Devices: the authorized, currently installed devices of the report area (fuses and
 *   transformers with current_hw_id set). A device removed before the report is not counted, and
 *   its records are read by its stable custom_id (F-75), so a hardware swap is not missing data.
 * - Each record at instant r covers [r, r + threshold], with the device's inactivity threshold
 *   (FALCON_INACTIVITY_HOURS for fuses, SMAC_INACTIVITY_HOURS for transformers, F-36/F-37); a SMAC
 *   record is a record in any of its three tables (TD-07).
 * - Missing time of a device = [from, end] minus the union of those intervals, end = min(to, now).
 * - percent = 100 × (1 − Σ missing / (devices × (end − from))), one decimal.
 * - null (n/a) when there is no device or the window is empty (from ≥ end, e.g. a future range).
 *
 * Every missing instant of [from, end] lies in exactly one of three places, so a device is fully
 * described by its first and last record in [from − threshold, end] and its gaps longer than the
 * threshold between consecutive records (CoverageRecords):
 * - initial: before the first record (the pre-window record, if any, is that first record);
 * - intermediate: inside a gap, after previous + threshold;
 * - final: after the last record + threshold.
 * A record older than from − threshold covers nothing of the window, so it is never needed.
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
  /** undefined: no record in [from − threshold, end]. */
  records?: CoverageRecords;
}

export interface CoverageThresholdsMs {
  falcon: number;
  smac: number;
}

export interface DataCoverage {
  /** null = n/a (no device, or an empty window). */
  percent: number | null;
  devices: number;
  window_seconds: number;
  missing_seconds: number;
}

/** Missing milliseconds of one device in [from, end] (from < end). */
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
  const fromMs = from.getTime();
  const endMs = end.getTime();
  const windowMs = Math.max(0, endMs - fromMs);

  if (devices.length === 0 || windowMs === 0) {
    return {
      percent: null,
      devices: devices.length,
      window_seconds: Math.floor(windowMs / 1000),
      missing_seconds: 0,
    };
  }

  const missingMs = devices.reduce(
    (total, device) =>
      total +
      deviceMissingMs(
        device.records,
        thresholds[device.kind],
        fromMs,
        endMs,
      ),
    0,
  );
  const ratio = 1 - missingMs / (devices.length * windowMs);

  return {
    percent: Math.round(ratio * 1000) / 10,
    devices: devices.length,
    window_seconds: Math.floor(windowMs / 1000),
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
