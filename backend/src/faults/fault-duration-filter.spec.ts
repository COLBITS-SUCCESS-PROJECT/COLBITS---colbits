import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  faultDurationSeconds,
  filterByMinimumDuration,
  openFaultReferenceEnd,
  parseOptionalMinDurationFilter,
  parseOptionalMinDurationMinutes,
  resolveMinimumDurationFilter,
} from './fault-duration-filter';
import { FaultsService } from './faults.service';

const faultOfSeconds = (id: string, durationSeconds: number) => {
  const startedAt = new Date('2026-11-01T10:00:00.000Z');
  return {
    id,
    startedAt,
    endedAt: new Date(startedAt.getTime() + durationSeconds * 1000),
  };
};

const serviceWithConfig = (values: Record<string, unknown>) =>
  new FaultsService({
    get: (key: string) => values[key],
  } as unknown as ConfigService);

describe('fault-duration-filter (SCRUM-331 · F-52, F-53, F-54, NF-10)', () => {
  const NOW = new Date('2026-11-02T00:00:00.000Z');

  describe('SCRUM-331 acceptance scenarios', () => {
    const momentary20s = faultOfSeconds('20s', 20);
    const medium3min = faultOfSeconds('3min', 180);
    const long10min = faultOfSeconds('10min', 600);

    it('counts both a 20s momentary opening and a 10min fault when the filter is off (F-52)', () => {
      const faultsService = serviceWithConfig({
        FAULT_MIN_DURATION_MINUTES: '1',
      });
      const filter = resolveMinimumDurationFilter(
        { minDurationFilter: false },
        faultsService.getMinDurationMinutes(),
      );

      expect(filter).toEqual({
        active: false,
        threshold_minutes: 1,
        threshold_seconds: 60,
      });

      const included = filterByMinimumDuration(
        [momentary20s, long10min],
        filter,
        (fault) => faultDurationSeconds(fault, NOW),
      );
      expect(included.map((f) => f.id)).toEqual(['20s', '10min']);
    });

    it('counts only the 10min fault when the filter is on at 1 minute (F-53, F-54)', () => {
      const faultsService = serviceWithConfig({
        FAULT_MIN_DURATION_MINUTES: '1',
      });
      const filter = resolveMinimumDurationFilter(
        { minDurationFilter: true },
        faultsService.getMinDurationMinutes(),
      );

      expect(filter).toEqual({
        active: true,
        threshold_minutes: 1,
        threshold_seconds: 60,
      });

      const included = filterByMinimumDuration(
        [momentary20s, long10min],
        filter,
        (fault) => faultDurationSeconds(fault, NOW),
      );
      expect(included.map((f) => f.id)).toEqual(['10min']);
    });

    it('excludes a 3min fault when FAULT_MIN_DURATION_MINUTES changes from 1 to 5 without code changes (NF-10)', () => {
      const env: Record<string, string> = { FAULT_MIN_DURATION_MINUTES: '1' };
      const faultsService = serviceWithConfig(env);
      const allFaults = [momentary20s, medium3min, long10min];

      const atOneMin = resolveMinimumDurationFilter(
        { minDurationFilter: true },
        faultsService.getMinDurationMinutes(),
      );
      expect(
        filterByMinimumDuration(allFaults, atOneMin, (fault) =>
          faultDurationSeconds(fault, NOW),
        ).map((f) => f.id),
      ).toEqual(['3min', '10min']);

      // Change configuration at runtime without code changes.
      env.FAULT_MIN_DURATION_MINUTES = '5';
      const atFiveMin = resolveMinimumDurationFilter(
        { minDurationFilter: true },
        faultsService.getMinDurationMinutes(),
      );
      expect(atFiveMin).toEqual({
        active: true,
        threshold_minutes: 5,
        threshold_seconds: 300,
      });
      expect(
        filterByMinimumDuration(allFaults, atFiveMin, (fault) =>
          faultDurationSeconds(fault, NOW),
        ).map((f) => f.id),
      ).toEqual(['10min']);
    });
  });

  describe('query parameter parsing', () => {
    it('parses min_duration_filter booleans and rejects invalid or repeated values', () => {
      expect(parseOptionalMinDurationFilter(undefined)).toBe(false);
      expect(parseOptionalMinDurationFilter('')).toBe(false);
      expect(parseOptionalMinDurationFilter('false')).toBe(false);
      expect(parseOptionalMinDurationFilter('0')).toBe(false);
      expect(parseOptionalMinDurationFilter('true')).toBe(true);
      expect(parseOptionalMinDurationFilter('1')).toBe(true);

      expect(() => parseOptionalMinDurationFilter('yes')).toThrow(
        new BadRequestException('min_duration_filter must be true or false'),
      );
      expect(() => parseOptionalMinDurationFilter(['true', 'false'])).toThrow(
        new BadRequestException('min_duration_filter must be given only once'),
      );
    });

    it('parses positive min_duration_minutes and rejects invalid or repeated values', () => {
      expect(parseOptionalMinDurationMinutes(undefined)).toBeUndefined();
      expect(parseOptionalMinDurationMinutes('')).toBeUndefined();
      expect(parseOptionalMinDurationMinutes('5')).toBe(5);
      expect(parseOptionalMinDurationMinutes('2.5')).toBe(2.5);

      for (const bad of ['0', '-1', 'abc', 'Infinity']) {
        expect(() => parseOptionalMinDurationMinutes(bad)).toThrow(
          new BadRequestException(
            'min_duration_minutes must be a positive number',
          ),
        );
      }
      expect(() => parseOptionalMinDurationMinutes(['1', '5'])).toThrow(
        new BadRequestException('min_duration_minutes must be given only once'),
      );
    });
  });

  describe('open fault reference end', () => {
    it('uses the earlier of periodEnd and now for open faults', () => {
      const earlier = new Date('2026-11-01T12:00:00.000Z');
      const later = new Date('2026-11-05T12:00:00.000Z');
      expect(openFaultReferenceEnd(earlier, later)).toBe(earlier);
      expect(openFaultReferenceEnd(later, earlier)).toBe(earlier);

      const openFault = {
        startedAt: new Date('2026-11-01T11:55:00.000Z'),
        endedAt: null,
      };
      expect(faultDurationSeconds(openFault, earlier)).toBe(300);
    });
  });
});