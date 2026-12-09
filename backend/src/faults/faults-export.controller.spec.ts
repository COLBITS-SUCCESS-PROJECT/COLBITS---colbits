import {
  BadRequestException,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { strFromU8, unzipSync } from 'fflate';
import type { Request } from 'express';
import { ScopeService } from '../scope/scope.service';
import { ScopeContext } from '../scope/scope.types';
import { ActiveFaultsService } from './active-faults.service';
import { FaultIndicatorsService } from './fault-indicators.service';
import { FaultsController } from './faults.controller';
import {
  DATA_COVERAGE_DEFINITION,
  type HistoryReport,
  HistoryReportService,
  REPORT_ROW_DEFINITION,
  REPORT_SCOPE_NOTE,
} from './report/history-report.service';

const SCOPE: ScopeContext = { kind: 'restricted', userId: 2 };

const REPORT: HistoryReport = {
  metadata: {
    requested_by: 'Demo Client',
    generated_at: '2026-12-09T10:00:00.000-05:00',
    timezone: 'America/Bogota',
    period: {
      from: '2025-04-01T00:00:00.000-05:00',
      to: '2025-04-01T23:59:59.999-05:00',
    },
    filter: null,
    grouping_window_minutes: 5,
    minimum_duration_filter: { active: false, threshold_minutes: 1 },
    data_coverage: {
      percent: null,
      devices: 0,
      window_seconds: 0,
      missing_seconds: 0,
      definition: DATA_COVERAGE_DEFINITION,
      provisional: true,
    },
    row_definition: { text: REPORT_ROW_DEFINITION, provisional: true },
    scope_note: REPORT_SCOPE_NOTE,
  },
  indicators: {
    generated_at: '2026-12-09T15:00:00.000Z',
    period: { from: '2025-04-01T05:00:00.000Z', to: '2025-04-02T04:59:59.999Z' },
    minimum_duration_filter: {
      active: false,
      threshold_minutes: 1,
      threshold_seconds: 60,
    },
    total_faults: 0,
    duration: { average_seconds: null, max_seconds: null },
    by_substation: [],
    by_circuit: [],
    node_ranking: [],
    longest_faults: [],
  },
};

function controllerWith() {
  const scopeService = { resolve: jest.fn().mockResolvedValue(SCOPE) };
  const historyReportService = { build: jest.fn().mockResolvedValue(REPORT) };
  const controller = new FaultsController(
    {} as ActiveFaultsService,
    scopeService as unknown as ScopeService,
    {} as FaultIndicatorsService,
    historyReportService as unknown as HistoryReportService,
  );
  return { controller, scopeService, historyReportService };
}

const requestFor = (sub: unknown) => ({ user: { sub } }) as unknown as Request;

async function bodyOf(file: StreamableFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.getStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const QUERY = {
  from: '2025-04-01T00:00:00-05:00',
  to: '2025-04-01T23:59:59.999-05:00',
  circuit_id: '3',
  min_duration_filter: 'true',
};

describe('FaultsController exports (SCRUM-327 · GET /faults/indicators/csv|xlsx)', () => {
  it('builds the report of the token user with the parsed indicators query', async () => {
    const { controller, scopeService, historyReportService } = controllerWith();

    await controller.downloadIndicatorsCsv(requestFor(2), QUERY);

    expect(scopeService.resolve).toHaveBeenCalledWith(2);
    expect(historyReportService.build).toHaveBeenCalledWith(2, SCOPE, {
      from: new Date('2025-04-01T05:00:00.000Z'),
      to: new Date('2025-04-02T04:59:59.999Z'),
      zoneId: undefined,
      substationId: undefined,
      circuitId: 3,
      nodeId: undefined,
      minDurationFilter: true,
      minDurationMinutes: undefined,
    });
  });

  it('returns the CSV as a UTF-8 attachment', async () => {
    const { controller } = controllerWith();

    const file = await controller.downloadIndicatorsCsv(requestFor(2), QUERY);

    expect(file.getHeaders()).toMatchObject({
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="colbits-history-2025-04-01-2025-04-01.csv"',
    });
    const body = await bodyOf(file);
    expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(body.toString('utf8')).toContain('"Requested by","Demo Client"');
  });

  it('returns the XLSX workbook as an attachment', async () => {
    const { controller } = controllerWith();

    const file = await controller.downloadIndicatorsXlsx(requestFor(2), QUERY);

    expect(file.getHeaders()).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="colbits-history-2025-04-01-2025-04-01.xlsx"',
    });
    const entries = unzipSync(new Uint8Array(await bodyOf(file)));
    expect(strFromU8(entries['xl/worksheets/sheet1.xml'])).toContain('Demo Client');
  });

  it.each([
    [{ from: '2025-04-02T00:00:00Z', to: '2025-04-01T00:00:00Z' }, 'from must be earlier'],
    [{ circuit_id: 'abc' }, 'circuit_id must be a positive integer'],
    [{ min_duration_filter: 'yes' }, 'min_duration_filter must be true or false'],
    [{ circuit_id: ['1', '2'] }, 'circuit_id must be a single value'],
  ])('rejects %j with 400 before building the report', async (query, message) => {
    const { controller, historyReportService } = controllerWith();

    const promise = controller.downloadIndicatorsXlsx(requestFor(2), query);

    await expect(promise).rejects.toBeInstanceOf(BadRequestException);
    await expect(promise).rejects.toThrow(message);
    expect(historyReportService.build).not.toHaveBeenCalled();
  });

  it('rejects a request without a valid user id with 401', async () => {
    const { controller } = controllerWith();
    await expect(
      controller.downloadIndicatorsCsv(requestFor(undefined), QUERY),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(['downloadIndicatorsCsv', 'downloadIndicatorsXlsx'])(
    '%s is protected by the authentication guard and never cached',
    (method) => {
      const handler = (FaultsController.prototype as unknown as Record<string, object>)[
        method
      ];
      const guards: unknown[] = Reflect.getMetadata('__guards__', handler) ?? [];
      expect(guards.map((guard) => (guard as { name: string }).name)).toContain(
        'AuthGuard',
      );
      expect(Reflect.getMetadata('__headers__', handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
    },
  );

  it('keeps the documented query parameters of GET /faults/indicators', () => {
    const names = (method: string): string[] =>
      (
        Reflect.getMetadata(
          'swagger/apiParameters',
          (FaultsController.prototype as unknown as Record<string, object>)[method],
        ) as Array<{ name: string }>
      ).map((parameter) => parameter.name);

    // Same order as the former stacked @ApiQuery decorators (applied bottom-up).
    const indicators = [
      'min_duration_minutes',
      'min_duration_filter',
      'node_id',
      'circuit_id',
      'substation_id',
      'zone_id',
      'to',
      'from',
    ];
    expect(names('getIndicators')).toEqual(indicators);
    expect(names('downloadIndicatorsCsv')).toEqual(indicators);
    expect(names('downloadIndicatorsXlsx')).toEqual(indicators);
  });
});
