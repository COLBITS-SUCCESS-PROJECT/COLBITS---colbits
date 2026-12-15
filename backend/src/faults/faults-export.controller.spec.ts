import {
  BadRequestException,
  INestApplication,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { strFromU8, unzipSync } from 'fflate';
import type { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { ScopeService } from '../scope/scope.service';
import { ScopeContext } from '../scope/scope.types';
import { ActiveFaultsService } from './active-faults.service';
import { FaultIndicatorsService } from './fault-indicators.service';
import { FaultsController } from './faults.controller';
import {
  dataCoverageDefinition,
  type HistoryReport,
  HistoryReportService,
  REPORT_ROW_DEFINITION,
  REPORT_SCOPE_NOTE,
} from './report/history-report.service';
import { type PdfReportData, pdfReportData } from './report/pdf-report-data';
import type { HistoryResponseDto } from '../history/dto/history.dto';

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
      falcon: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
      smac: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
      definition: dataCoverageDefinition(9, 3),
    },
    row_definition: { text: REPORT_ROW_DEFINITION },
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

const PDF_DATA: PdfReportData = pdfReportData(
  REPORT,
  {
    interval: 'day',
    minimum_duration_filter: { active: false, threshold_minutes: 1, threshold_seconds: 60 },
    totals: { fuse_faults: 0, voltage_alarms: 0 },
    series: [
      {
        start: '2025-04-01T05:00:00.000Z',
        end: '2025-04-02T05:00:00.000Z',
        is_partial: false,
        fuse_faults: 0,
        voltage_alarms: 0,
      },
    ],
    phase_distribution: { single_phase: 0, two_phase: 0, three_phase: 0, unclassified: 0 },
  } as unknown as HistoryResponseDto,
  { from: '2025-04-01T00:00:00.000-05:00', to: '2025-04-02T00:00:00.000-05:00' },
);

function controllerWith() {
  const scopeService = { resolve: jest.fn().mockResolvedValue(SCOPE) };
  const historyReportService = {
    build: jest.fn().mockResolvedValue(REPORT),
    buildPdfData: jest.fn().mockResolvedValue(PDF_DATA),
  };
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
      disposition: 'attachment; filename="colbits-historico-2025-04-01-2025-04-01.csv"',
    });
    const body = await bodyOf(file);
    expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(body.toString('utf8')).toContain('"Solicitado por","Demo Client"');
  });

  it('returns the XLSX workbook as an attachment', async () => {
    const { controller } = controllerWith();

    const file = await controller.downloadIndicatorsXlsx(requestFor(2), QUERY);

    expect(file.getHeaders()).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="colbits-historico-2025-04-01-2025-04-01.xlsx"',
    });
    const entries = unzipSync(new Uint8Array(await bodyOf(file)));
    expect(strFromU8(entries['xl/worksheets/sheet1.xml'])).toContain('Demo Client');
  });

  it('returns the PDF of the shared report data as an attachment (SCRUM-329)', async () => {
    const { controller, scopeService, historyReportService } = controllerWith();

    const file = await controller.downloadIndicatorsPdf(requestFor(2), QUERY);

    expect(scopeService.resolve).toHaveBeenCalledWith(2);
    expect(historyReportService.buildPdfData).toHaveBeenCalledWith(
      2,
      SCOPE,
      expect.objectContaining({
        from: new Date('2025-04-01T05:00:00.000Z'),
        to: new Date('2025-04-02T04:59:59.999Z'),
        circuitId: 3,
        minDurationFilter: true,
      }),
    );
    expect(historyReportService.build).not.toHaveBeenCalled();
    expect(file.getHeaders()).toMatchObject({
      type: 'application/pdf',
      disposition: 'attachment; filename="colbits-historico-2025-04-01-2025-04-01.pdf"',
    });
    expect((await bodyOf(file)).subarray(0, 5).toString('latin1')).toBe('%PDF-');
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
    await expect(controller.downloadIndicatorsPdf(requestFor(2), query)).rejects.toThrow(message);
    expect(historyReportService.buildPdfData).not.toHaveBeenCalled();
  });

  describe('range limit of GET /history (366 days), exports only', () => {
    const LIMIT_MESSAGE = 'The range between from and to must not exceed 366 days';

    it.each([
      ['exactly 366 days', '2025-01-01T00:00:00Z', '2026-01-02T00:00:00Z'],
      // The longest frontend selection: 366 inclusive Bogotá days (periodRange.ts).
      ['366 inclusive Bogotá days', '2025-12-09T00:00:00-05:00', '2026-12-09T23:59:59.999-05:00'],
    ])('accepts %s in every format', async (_label, from, to) => {
      const { controller, historyReportService } = controllerWith();

      await controller.downloadIndicatorsCsv(requestFor(2), { from, to });
      await controller.downloadIndicatorsXlsx(requestFor(2), { from, to });
      await controller.downloadIndicatorsPdf(requestFor(2), { from, to });

      expect(historyReportService.build).toHaveBeenCalledTimes(2);
      expect(historyReportService.buildPdfData).toHaveBeenCalledTimes(1);
    });

    it('accepts the default period of 30 days before to', async () => {
      const { controller, historyReportService } = controllerWith();
      await controller.downloadIndicatorsCsv(requestFor(2), { to: '2026-12-09T00:00:00Z' });
      expect(historyReportService.build).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['366 days and 1 ms', '2025-01-01T00:00:00Z', '2026-01-02T00:00:00.001Z'],
      ['367 inclusive Bogotá days', '2025-12-08T00:00:00-05:00', '2026-12-09T23:59:59.999-05:00'],
      ['two years', '2024-12-09T00:00:00-05:00', '2026-12-09T23:59:59.999-05:00'],
    ])('rejects %s with 400 before resolving the scope', async (_label, from, to) => {
      for (const download of [
        'downloadIndicatorsCsv',
        'downloadIndicatorsXlsx',
        'downloadIndicatorsPdf',
      ] as const) {
        const { controller, scopeService, historyReportService } = controllerWith();

        const promise = controller[download](requestFor(2), { from, to });

        await expect(promise).rejects.toBeInstanceOf(BadRequestException);
        await expect(promise).rejects.toThrow(LIMIT_MESSAGE);
        expect(scopeService.resolve).not.toHaveBeenCalled();
        expect(historyReportService.build).not.toHaveBeenCalled();
        expect(historyReportService.buildPdfData).not.toHaveBeenCalled();
      }
    });

    it('keeps GET /faults/indicators without a range limit', async () => {
      const getIndicators = jest.fn().mockResolvedValue(REPORT.indicators);
      const controller = new FaultsController(
        {} as ActiveFaultsService,
        { resolve: jest.fn().mockResolvedValue(SCOPE) } as unknown as ScopeService,
        { getIndicators } as unknown as FaultIndicatorsService,
      );

      await controller.getIndicators(
        requestFor(2),
        '2024-12-09T00:00:00-05:00',
        '2026-12-09T23:59:59.999-05:00',
      );

      expect(getIndicators).toHaveBeenCalledWith(
        SCOPE,
        expect.objectContaining({
          from: new Date('2024-12-09T05:00:00.000Z'),
          to: new Date('2026-12-10T04:59:59.999Z'),
        }),
      );
    });
  });

  it('rejects a request without a valid user id with 401', async () => {
    const { controller } = controllerWith();
    await expect(
      controller.downloadIndicatorsCsv(requestFor(undefined), QUERY),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(['downloadIndicatorsCsv', 'downloadIndicatorsXlsx', 'downloadIndicatorsPdf'])(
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

  it('keeps the query parameter metadata of GET /faults/indicators and lists the export ones in order', () => {
    const names = (method: string): string[] =>
      (
        Reflect.getMetadata(
          'swagger/apiParameters',
          (FaultsController.prototype as unknown as Record<string, object>)[method],
        ) as Array<{ name: string }>
      ).map((parameter) => parameter.name);

    // GET /faults/indicators: same metadata as the former stacked @ApiQuery decorators (bottom-up).
    expect(names('getIndicators')).toEqual([...QUERY_PARAMETERS].reverse());
    expect(names('downloadIndicatorsCsv')).toEqual(QUERY_PARAMETERS);
    expect(names('downloadIndicatorsXlsx')).toEqual(QUERY_PARAMETERS);
    expect(names('downloadIndicatorsPdf')).toEqual(QUERY_PARAMETERS);
  });
});

const QUERY_PARAMETERS = [
  'from',
  'to',
  'zone_id',
  'substation_id',
  'circuit_id',
  'node_id',
  'min_duration_filter',
  'min_duration_minutes',
];

interface OperationDocument {
  parameters: Array<{ name: string; in: string; required: boolean; schema: object }>;
  responses: Record<string, { content?: Record<string, { schema: object }> }>;
}

describe('FaultsController OpenAPI document (SCRUM-327)', () => {
  let app: INestApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [FaultsController],
      providers: [
        { provide: ActiveFaultsService, useValue: {} },
        { provide: ScopeService, useValue: {} },
        { provide: FaultIndicatorsService, useValue: {} },
        { provide: HistoryReportService, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  });

  afterAll(async () => {
    await app.close();
  });

  const operation = (path: string) =>
    document.paths[path].get as unknown as OperationDocument;
  const contentTypes = (path: string) =>
    Object.fromEntries(
      Object.entries(operation(path).responses).map(([status, response]) => [
        status,
        Object.keys(response.content ?? {}),
      ]),
    );

  it('documents GET /faults/indicators as before: parameters in order, JSON responses', () => {
    expect(operation('/faults/indicators').parameters.map((p) => p.name)).toEqual(
      QUERY_PARAMETERS,
    );
    expect(contentTypes('/faults/indicators')).toEqual({
      '200': ['application/json'],
      '400': ['application/json'],
      '401': ['application/json'],
    });
  });

  it.each([
    ['/faults/indicators/csv', 'text/csv; charset=utf-8'],
    [
      '/faults/indicators/xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    ['/faults/indicators/pdf', 'application/pdf'],
  ])('documents %s: the parameters of the indicators, a file download and JSON errors', (path, type) => {
    expect(operation(path).parameters).toEqual(operation('/faults/indicators').parameters);
    expect(contentTypes(path)).toEqual({
      '200': [type],
      '400': ['application/json'],
      '401': ['application/json'],
      '404': ['application/json'],
    });
    expect(operation(path).responses['200'].content?.[type].schema).toEqual({
      type: 'string',
      format: 'binary',
    });
    expect(operation(path).responses['404'].content?.['application/json'].schema).toEqual({
      $ref: '#/components/schemas/ErrorResponseDto',
    });
  });
});
