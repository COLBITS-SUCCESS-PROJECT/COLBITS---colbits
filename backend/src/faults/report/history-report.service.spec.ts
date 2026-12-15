import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { User } from '../../auth/user.entity';
import type { HistoryResponseDto } from '../../history/dto/history.dto';
import type { HistoryService } from '../../history/history.service';
import { Node } from '../../nodes/node.entity';
import { ScopeContext } from '../../scope/scope.types';
import { FaultIndicatorsResponseDto } from '../dto/fault-indicators.dto';
import type {
  FaultIndicatorsQuery,
  FaultIndicatorsService,
} from '../fault-indicators.service';
import type { FaultsService } from '../faults.service';
import { COVERAGE_DEVICES_SQL, COVERAGE_RECORDS_SQL } from './coverage-queries';
import { type CoverageDeviceRow } from './coverage-queries';
import {
  dataCoverageDefinition,
  HistoryReportService,
  REPORT_ROW_DEFINITION,
  toBogotaIso,
} from './history-report.service';
import {
  REPORT_FILTER_NAME_SQL,
  SINGLE_FILTER_MESSAGE,
} from './report-selection';

const HOUR = 3_600_000;
const FROM = new Date('2026-11-01T05:00:00.000Z');
const TO = new Date('2026-11-03T05:00:00.000Z');
const NOW = new Date('2026-11-02T05:00:00.000Z'); // inside the period: coverage ends at now
const RESTRICTED: ScopeContext = { kind: 'restricted', userId: 7 };

function query(overrides: Partial<FaultIndicatorsQuery> = {}): FaultIndicatorsQuery {
  return { from: FROM, to: TO, minDurationFilter: false, ...overrides };
}

const INDICATORS = {
  minimum_duration_filter: {
    active: false,
    threshold_minutes: 1,
    threshold_seconds: 60,
  },
  total_faults: 0,
  node_ranking: [],
  longest_faults: [],
} as unknown as FaultIndicatorsResponseDto;

const HISTORY = {
  interval: 'day',
  minimum_duration_filter: { active: false, threshold_minutes: 1, threshold_seconds: 60 },
  totals: { fuse_faults: 1, voltage_alarms: 2 },
  series: [],
  phase_distribution: { single_phase: 1, two_phase: 0, three_phase: 0, unclassified: 0 },
} as unknown as HistoryResponseDto;

interface Setup {
  user?: Partial<User> | null;
  area?: { nodes: string[]; fuses: string[] | null };
  transformerArea?: { nodes: string[]; transformers: string[] | null };
  resolveError?: Error;
  /** Installed, registered in 2020 and reporting before the period unless overridden. */
  devices?: Array<
    Pick<CoverageDeviceRow, 'kind' | 'custom_id'> & Partial<CoverageDeviceRow>
  >;
  records?: unknown[];
  filterName?: string | null;
  config?: Record<string, string>;
}

function setup(options: Setup = {}) {
  const area = options.area ?? { nodes: ['N1'], fuses: null };
  const transformerArea = options.transformerArea ?? {
    nodes: area.nodes,
    transformers: null,
  };
  const calls: string[] = [];

  const nodesRepository = {
    query: jest.fn(async (sql: string) => {
      if (sql === COVERAGE_DEVICES_SQL) {
        calls.push('devices');
        return (options.devices ?? []).map((device) => ({
          installed: true,
          created_at: '2020-01-01T00:00:00.000Z',
          has_earlier_record: true,
          ...device,
        }));
      }
      if (sql === COVERAGE_RECORDS_SQL) {
        calls.push('records');
        return options.records ?? [];
      }
      if (sql === REPORT_FILTER_NAME_SQL) {
        calls.push('filterName');
        return [{ name: options.filterName ?? null }];
      }
      throw new Error(`unexpected SQL ${sql}`);
    }),
  };
  const usersRepository = {
    findOne: jest.fn(async () => {
      calls.push('user');
      return options.user === undefined
        ? { id: 7, username: 'client@test.local', full_name: 'Ana María Pérez' }
        : options.user;
    }),
  };
  const historyService = {
    resolveArea: jest.fn(async () => {
      calls.push('resolveArea');
      if (options.resolveError) throw options.resolveError;
      return area;
    }),
    resolveTransformerArea: jest.fn(async () => {
      calls.push('resolveTransformerArea');
      if (options.resolveError) throw options.resolveError;
      return transformerArea;
    }),
    history: jest.fn(async () => {
      calls.push('history');
      return HISTORY;
    }),
  };
  const faultIndicatorsService = {
    indicatorsForArea: jest.fn(async () => {
      calls.push('indicators');
      return INDICATORS;
    }),
  };
  const faultsService = { getGroupingWindowMinutes: jest.fn(() => 5) };
  const configService = {
    get: jest.fn((key: string) => options.config?.[key]),
  };

  const service = new HistoryReportService(
    nodesRepository as unknown as Repository<Node>,
    usersRepository as unknown as Repository<User>,
    historyService as unknown as HistoryService,
    faultIndicatorsService as unknown as FaultIndicatorsService,
    faultsService as unknown as FaultsService,
    configService as unknown as ConfigService,
  );

  return {
    service,
    calls,
    nodesRepository,
    usersRepository,
    historyService,
    faultIndicatorsService,
  };
}

describe('HistoryReportService (SCRUM-327 · F-76, F-78, F-80)', () => {
  it('builds the metadata with one injected now (generated_at, indicators and coverage end)', async () => {
    const { service, faultIndicatorsService, nodesRepository } = setup({
      devices: [{ kind: 'falcon', custom_id: 'N1-R' }],
      records: [
        {
          kind: 'falcon',
          custom_id: 'N1-R',
          first_at: FROM,
          last_at: new Date(FROM.getTime() + 20 * HOUR),
          gaps: [],
        },
      ],
    });

    const report = await service.build(7, RESTRICTED, query(), NOW);

    expect(faultIndicatorsService.indicatorsForArea).toHaveBeenCalledWith(
      { nodes: ['N1'], fuses: null },
      query(),
      NOW,
    );
    const recordsCall = nodesRepository.query.mock.calls.find(
      ([sql]) => sql === COVERAGE_RECORDS_SQL,
    ) as unknown as [string, unknown[]];
    // end = min(to, now) = now.
    expect(recordsCall[1]).toEqual([
      ['N1-R'],
      [],
      [],
      FROM.toISOString(),
      NOW.toISOString(),
      9 * 3600,
      3 * 3600,
    ]);
    expect(report.indicators).toBe(INDICATORS);
    expect(report.metadata).toEqual({
      requested_by: 'Ana María Pérez',
      generated_at: '2026-11-02T00:00:00.000-05:00',
      timezone: 'America/Bogota',
      period: {
        from: '2026-11-01T00:00:00.000-05:00',
        to: '2026-11-03T00:00:00.000-05:00',
      },
      filter: null,
      grouping_window_minutes: 5,
      minimum_duration_filter: { active: false, threshold_minutes: 1 },
      data_coverage: {
        // Last record at from + 20 h, covered until + 29 h: nothing missing up to now (+24 h).
        falcon: {
          percent: 100,
          devices: 1,
          expected_seconds: 86_400,
          missing_seconds: 0,
        },
        smac: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
        // Default thresholds: Falcon 9 h, SMAC 3 h.
        definition: dataCoverageDefinition(9, 3),
      },
      row_definition: { text: REPORT_ROW_DEFINITION },
      scope_note: expect.stringContaining('alcance del usuario solicitante'),
    });
  });

  it.each([
    [null, 'client@test.local'],
    ['   ', 'client@test.local'],
    ['  Demo Client ', 'Demo Client'],
  ])('uses full_name %p or falls back to the username', async (fullName, expected) => {
    const { service } = setup({
      user: { id: 7, username: 'client@test.local', full_name: fullName },
    });
    const report = await service.build(7, RESTRICTED, query(), NOW);
    expect(report.metadata.requested_by).toBe(expected);
  });

  it('rejects a user that no longer exists with 401', async () => {
    const { service } = setup({ user: null });
    await expect(service.build(7, RESTRICTED, query(), NOW)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects more than one scope filter with 400 before any read', async () => {
    const { service, calls } = setup();
    const promise = service.build(
      7,
      RESTRICTED,
      query({ circuitId: 1, nodeId: 'N1' }),
      NOW,
    );
    await expect(promise).rejects.toBeInstanceOf(BadRequestException);
    await expect(promise).rejects.toThrow(SINGLE_FILTER_MESSAGE);
    expect(calls).toEqual([]);
  });

  it('never reads the filter name when the area rejects the selection (404)', async () => {
    const { service, calls, faultIndicatorsService } = setup({
      resolveError: new NotFoundException('Selected scope element not found'),
    });
    await expect(
      service.build(7, RESTRICTED, query({ circuitId: 99 }), NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls).not.toContain('filterName');
    expect(faultIndicatorsService.indicatorsForArea).not.toHaveBeenCalled();
  });

  it('reads the filter name after the area is resolved', async () => {
    const { service, calls, historyService } = setup({ filterName: 'CTO 7' });
    const report = await service.build(
      7,
      RESTRICTED,
      query({ circuitId: 7 }),
      NOW,
    );
    expect(historyService.resolveArea).toHaveBeenCalledWith(RESTRICTED, {
      zoneIds: [],
      substationIds: [],
      circuitIds: [7],
      nodes: [],
    });
    expect(calls.indexOf('filterName')).toBeGreaterThan(
      calls.indexOf('resolveTransformerArea'),
    );
    expect(report.metadata.filter).toEqual({
      type: 'circuit',
      id: '7',
      name: 'CTO 7',
    });
  });

  it('passes the device-level fuses and transformers to faults and coverage (F-08, F-10)', async () => {
    const { service, faultIndicatorsService, nodesRepository } = setup({
      area: { nodes: ['N1'], fuses: ['N1-A-R'] },
      transformerArea: { nodes: ['N1'], transformers: [] },
      devices: [{ kind: 'falcon', custom_id: 'N1-A-R' }],
    });

    const report = await service.build(7, RESTRICTED, query(), NOW);

    expect(faultIndicatorsService.indicatorsForArea).toHaveBeenCalledWith(
      { nodes: ['N1'], fuses: ['N1-A-R'] },
      query(),
      NOW,
    );
    expect(nodesRepository.query).toHaveBeenCalledWith(COVERAGE_DEVICES_SQL, [
      ['N1'],
      ['N1-A-R'],
      [],
      query().from.toISOString(),
      9 * 3600,
      3 * 3600,
    ]);
    // No record at all for the only authorized device: 0 %.
    expect(report.metadata.data_coverage.falcon.percent).toBe(0);
    expect(report.metadata.data_coverage.falcon.devices).toBe(1);
  });

  it('maps the compact gaps of the coverage read, with configured thresholds', async () => {
    const gapStart = new Date(FROM.getTime() + 2 * HOUR).toISOString();
    const gapEnd = new Date(FROM.getTime() + 10 * HOUR).toISOString();
    const { service } = setup({
      config: { SMAC_INACTIVITY_HOURS: '2' },
      devices: [{ kind: 'smac', custom_id: 'N1-T1-3' }],
      records: [
        {
          kind: 'smac',
          custom_id: 'N1-T1-3',
          first_at: FROM.toISOString(),
          last_at: NOW.toISOString(),
          gaps: [[gapStart, gapEnd]],
        },
      ],
    });

    const report = await service.build(7, RESTRICTED, query(), NOW);

    // Gap of 8 h with a 2 h threshold: 6 h missing out of 24 h.
    expect(report.metadata.data_coverage.smac.missing_seconds).toBe(6 * 3600);
    expect(report.metadata.data_coverage.smac.percent).toBe(75);
    // The configured threshold is also the one the definition states.
    expect(report.metadata.data_coverage.definition).toContain('SMAC 2 h');
  });

  it('places each device with the fields of the device read (DEC-EXP §1)', async () => {
    const { service } = setup({
      devices: [
        // New Falcon: no earlier record, first one at from + 12 h, reporting until now.
        { kind: 'falcon', custom_id: 'N1-A-R', has_earlier_record: false },
        // SMAC registered at from + 18 h that never reported: 6 h missing up to now.
        {
          kind: 'smac',
          custom_id: 'N1-T1-3',
          has_earlier_record: false,
          created_at: new Date(FROM.getTime() + 18 * HOUR).toISOString(),
        },
        // Removed Falcon without records in the period: not counted.
        { kind: 'falcon', custom_id: 'N1-B-R', installed: false },
      ],
      records: [
        {
          kind: 'falcon',
          custom_id: 'N1-A-R',
          first_at: new Date(FROM.getTime() + 12 * HOUR).toISOString(),
          last_at: NOW.toISOString(),
          gaps: [],
        },
      ],
    });

    const report = await service.build(7, RESTRICTED, query(), NOW);

    expect(report.metadata.data_coverage.falcon).toEqual({
      percent: 100,
      devices: 1,
      expected_seconds: 12 * 3600,
      missing_seconds: 0,
    });
    expect(report.metadata.data_coverage.smac).toEqual({
      percent: 0,
      devices: 1,
      expected_seconds: 6 * 3600,
      missing_seconds: 6 * 3600,
    });
  });

  it('gives n/a coverage without reading records for an empty scope', async () => {
    const { service, calls } = setup({
      area: { nodes: [], fuses: null },
      transformerArea: { nodes: [], transformers: null },
    });
    const report = await service.build(7, { kind: 'empty' }, query(), NOW);
    expect(report.metadata.data_coverage.falcon.percent).toBeNull();
    expect(report.metadata.data_coverage.smac.percent).toBeNull();
    expect(report.metadata.data_coverage.falcon.devices).toBe(0);
    expect(calls).not.toContain('devices');
    expect(calls).not.toContain('records');
  });

  it('gives n/a coverage for a period that has not started', async () => {
    const { service, calls } = setup({
      devices: [{ kind: 'falcon', custom_id: 'N1-R' }],
    });
    const future = new Date(NOW.getTime() + 24 * HOUR);
    const report = await service.build(
      7,
      RESTRICTED,
      query({ from: future, to: new Date(future.getTime() + HOUR) }),
      NOW,
    );
    expect(report.metadata.data_coverage.falcon.percent).toBeNull();
    expect(calls).not.toContain('records');
  });
});

describe('HistoryReportService.buildPdfData (SCRUM-329 · F-77, F-79, F-80)', () => {
  it('builds the report first, then reads the charts over the half-open range with the same now', async () => {
    const { service, calls, historyService, faultIndicatorsService } = setup({
      filterName: 'Circuit 7',
    });

    const data = await service.buildPdfData(7, RESTRICTED, query({ circuitId: 7 }), NOW);

    expect(calls.at(-1)).toBe('history');
    expect(calls.indexOf('indicators')).toBeLessThan(calls.indexOf('history'));
    expect(faultIndicatorsService.indicatorsForArea).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      NOW,
    );
    expect(historyService.history).toHaveBeenCalledTimes(1);
    expect(historyService.history).toHaveBeenCalledWith(
      RESTRICTED,
      {
        from: FROM,
        to: new Date(TO.getTime() + 1),
        interval: 'day',
        selection: { zoneIds: [], substationIds: [], circuitIds: [7], nodes: [] },
        minDurationFilter: false,
        minDurationMinutes: undefined,
      },
      NOW,
    );

    expect(data.metadata.generated_at).toBe(toBogotaIso(NOW));
    expect(data.indicators.total_faults).toBe(0);
    expect(data.charts).toMatchObject({ totals: HISTORY.totals, phase_distribution: HISTORY.phase_distribution });
    expect(data.charts.rules.period).toEqual({
      from: toBogotaIso(FROM),
      to: toBogotaIso(new Date(TO.getTime() + 1)),
      to_inclusive: false,
    });
  });

  it('passes the minimum-duration filter of the report to the charts (F-54)', async () => {
    const { service, historyService } = setup({ filterName: 'Circuit 7' });

    await service.buildPdfData(
      7,
      RESTRICTED,
      query({ circuitId: 7, minDurationFilter: true, minDurationMinutes: 5 }),
      NOW,
    );

    expect(historyService.history).toHaveBeenCalledWith(
      RESTRICTED,
      expect.objectContaining({ minDurationFilter: true, minDurationMinutes: 5 }),
      NOW,
    );
  });

  it('reads no chart data when the selection is rejected (404)', async () => {
    const { service, historyService } = setup({
      resolveError: new NotFoundException('Selected scope element not found'),
    });

    await expect(
      service.buildPdfData(7, RESTRICTED, query({ circuitId: 99 }), NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(historyService.history).not.toHaveBeenCalled();
  });

  it('reads no chart data for more than one scope filter (400)', async () => {
    const { service, historyService } = setup();

    await expect(
      service.buildPdfData(7, RESTRICTED, query({ circuitId: 7, nodeId: 'N1' }), NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(historyService.history).not.toHaveBeenCalled();
  });
});

describe('toBogotaIso', () => {
  it('formats an instant in Bogotá local time with its offset', () => {
    expect(toBogotaIso(new Date('2026-12-09T03:04:05.006Z'))).toBe(
      '2026-12-08T22:04:05.006-05:00',
    );
  });
});
