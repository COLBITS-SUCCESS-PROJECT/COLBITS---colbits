import { BadRequestException } from '@nestjs/common';
import type { MinimumDurationFilterDto } from './dto/fault-indicators.dto';
import type { FuseFault } from './fault-grouping';

/**
 * SCRUM-331 · US28 (F-52, F-53, F-54, NF-10) & US21 (F-69):
 * Shared minimum-duration filter query parsing, duration calculation, and filtering rules
 * reused across GET /history, GET /faults/indicators, and CSV/XLSX reports.
 */

export const MIN_DURATION_QUERY_PARAMETERS = [
  'min_duration_filter',
  'min_duration_minutes',
] as const;

export interface MinimumDurationFilterOptions {
  minDurationFilter: boolean;
  minDurationMinutes?: number;
}

export function parseOptionalMinDurationFilter(
  raw: unknown,
  name = 'min_duration_filter',
): boolean {
  if (raw === undefined || raw === '') return false;
  if (Array.isArray(raw)) {
    throw new BadRequestException(`${name} must be given only once`);
  }
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new BadRequestException(`${name} must be true or false`);
}

export function parseOptionalMinDurationMinutes(
  raw: unknown,
  name = 'min_duration_minutes',
): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (Array.isArray(raw)) {
    throw new BadRequestException(`${name} must be given only once`);
  }
  if (typeof raw !== 'string') {
    throw new BadRequestException(`${name} must be a positive number`);
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new BadRequestException(`${name} must be a positive number`);
  }
  return parsed;
}

/**
 * Resolves active state and threshold (in minutes and seconds).
 * Query override takes precedence; otherwise reads the live NF-10 configured value.
 */
export function resolveMinimumDurationFilter(
  options: MinimumDurationFilterOptions,
  configuredMinDurationMinutes: number,
): MinimumDurationFilterDto {
  const thresholdMinutes =
    options.minDurationMinutes ?? configuredMinDurationMinutes;
  const thresholdSeconds = Math.round(thresholdMinutes * 60);

  return {
    active: options.minDurationFilter,
    threshold_minutes: thresholdMinutes,
    threshold_seconds: thresholdSeconds,
  };
}

/** Reference end instant for faults still open when computing historical duration. */
export function openFaultReferenceEnd(periodEnd: Date, now: Date): Date {
  return periodEnd.getTime() < now.getTime() ? periodEnd : now;
}

/** Whole-second fault duration from first opening to resolution (or openReferenceEnd if still open). */
export function faultDurationSeconds(
  fault: Pick<FuseFault, 'startedAt' | 'endedAt'>,
  openReferenceEnd: Date,
): number {
  const endInstant = fault.endedAt ?? openReferenceEnd;
  return Math.max(
    0,
    Math.floor((endInstant.getTime() - fault.startedAt.getTime()) / 1000),
  );
}

/**
 * When the filter is off, every fault—including momentary openings (F-52)—passes.
 * When active, only faults strictly longer than threshold_seconds pass (F-53, F-69).
 */
export function passesMinimumDurationFilter(
  durationSeconds: number,
  filter: Pick<MinimumDurationFilterDto, 'active' | 'threshold_seconds'>,
): boolean {
  return !filter.active || durationSeconds > filter.threshold_seconds;
}

/** Filters items using the shared minimum-duration predicate. */
export function filterByMinimumDuration<T>(
  items: readonly T[],
  filter: Pick<MinimumDurationFilterDto, 'active' | 'threshold_seconds'>,
  durationSecondsOf: (item: T) => number,
): T[] {
  if (!filter.active) return [...items];
  return items.filter((item) =>
    passesMinimumDurationFilter(durationSecondsOf(item), filter),
  );
}