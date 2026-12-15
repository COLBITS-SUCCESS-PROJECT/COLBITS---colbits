import {
  applyDecorators,
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
  Req,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { MAX_RANGE_DAYS } from '../history/history-params';
import { ScopeService } from '../scope/scope.service';
import { ActiveFaultsService } from './active-faults.service';
import { FaultIndicatorsResponseDto } from './dto/fault-indicators.dto';
import {
  ActiveFaultsResponseDto,
  RESOLVED_WINDOWS,
  type ResolvedWindow,
} from './dto/faults.dto';
import {
  parseOptionalMinDurationFilter,
  parseOptionalMinDurationMinutes,
} from './fault-duration-filter';
import {
  FaultIndicatorsQuery,
  FaultIndicatorsService,
} from './fault-indicators.service';
import {
  type HistoryReport,
  HistoryReportService,
} from './report/history-report.service';
import { reportFileName } from './report/report-columns';
import { CSV_CONTENT_TYPE, reportCsv } from './report/report-csv';
import { PDF_CONTENT_TYPE, reportPdf } from './report/report-pdf';
import { XLSX_CONTENT_TYPE, reportXlsx } from './report/report-xlsx';

const DEFAULT_INDICATORS_RANGE_DAYS = 30;
const DAY_MS = 24 * 3_600_000;

const EXPORT_DESCRIPTION =
  'Downloads the historical fault report of the period and scope element, with the query parameters and fault ' +
  'semantics of GET /faults/indicators: grouped fuse faults overlapping the inclusive range, minimum-duration filter. ' +
  'The file starts with the report header (F-78): requested by (full name, or the username), generated at, period, ' +
  'scope filter, fault grouping window (FAULT_GROUPING_WINDOW_MINUTES), the minimum-duration threshold only when the ' +
  'filter is active, data coverage, and the indicators (total faults, average and maximum duration). Then one row per ' +
  'fault, every fault of the period without limit (F-76), oldest first. Times are America/Bogota (UTC-05:00). ' +
  'Only data inside the user scope is included, in rows, totals and aggregates (F-10, F-80); a device-level assignment ' +
  'restricts faults and coverage to the authorized devices. At most one of zone_id, substation_id, circuit_id and ' +
  'node_id is accepted (400 otherwise); an unknown element and one outside the scope give the same 404. ' +
  'The range from to to may not exceed 366 days (the GET /history limit; 400 otherwise): 366 inclusive Bogotá days ' +
  'from 00:00:00 to 23:59:59.999 are accepted. Without from, the period is the 30 days before to. ' +
  'Data coverage (confirmed by Colbits, DEC-EXP §1), one value for Falcon and one for SMAC: the share of the ' +
  'expected device time with data, from the period start up to its end or the report time; each record covers its ' +
  'device inactivity threshold after it (FALCON_INACTIVITY_HOURS, SMAC_INACTIVITY_HOURS). Each device counts from ' +
  'its first record when it has none before the period, from its registration when it never reported, and a ' +
  'removed one up to its last record plus the threshold; n/a without devices or before the period starts. ' +
  'Rows (confirmed by Colbits, DEC-EXP §2): grouped faults overlapping the period, also the ones that started before ' +
  'it, with a "started before the period" column (Sí/No). A fault still open is measured up to the generation time, ' +
  'so two exports of the same period made at different times can differ in the open faults. Responses are not cached ' +
  '(Cache-Control: no-store); errors are JSON.';

const PDF_DESCRIPTION =
  'Downloads the historical fault report of the period and scope element as a PDF, generated on the server from the ' +
  'same report data as the CSV and XLSX exports and the same query parameters as GET /faults/indicators (F-77). ' +
  'Contents: the report header of the exports (F-78: requested by, generated at, period, scope filter, fault ' +
  'grouping window, the minimum-duration threshold only when the filter is active, data coverage (Falcon and SMAC) and the ' +
  'definitions); the fault indicators (total faults, average and maximum duration, faults by substation and by ' +
  'circuit, the 5 nodes with most faults and the 5 longest faults, each with its total count); and the charts of ' +
  'Historical Analysis (fault trend per day, or per week above 62 days, with loss-of-voltage alarms, and the phase ' +
  'distribution). Each section prints its counting rule. Indicators: grouped fuse faults overlapping the inclusive ' +
  'range, after the minimum-duration filter when it is active (GET /faults/indicators). Charts: grouped fuse faults ' +
  'and loss-of-voltage alarms of the authorized fuses that start in [from, to + 1 ms), with the minimum-duration ' +
  'filter on the fuse faults and the phase distribution when it is active; loss-of-voltage alarms are never ' +
  'filtered (GET /history over that half-open range: for whole days ending at 23:59:59.999, from the first midnight to ' +
  'the next midnight after the last day). No figure is calculated twice: both come from the server services of the ' +
  'screen. Only data inside the user scope is included (F-10, F-80); a device-level assignment restricts faults, ' +
  'alarms and coverage to the authorized devices. At most one scope filter (400 otherwise); an unknown element and ' +
  'one outside the scope give the same 404; the range may not exceed 366 days (400). Times are America/Bogota. ' +
  'Open faults are measured up to the generation time, so two exports of the same period can differ. Text is never ' +
  'cut: long values wrap. Labels are in Spanish. Names in Latin, Greek and Cyrillic scripts print as stored (an embedded ' +
  'DejaVu Sans font covers what Windows-1252 does not); CJK, Indic, Thai, right-to-left scripts and most emoji ' +
  'print as "?". ' +
  'Responses are not cached (Cache-Control: no-store); errors are JSON.';

/**
 * Responses shared by the CSV, XLSX and PDF exports: only the 200 body is the file (contentType);
 * the error responses keep the default application/json of ErrorResponseDto.
 */
function ApiExportResponses(contentType: string, fileDescription: string): MethodDecorator {
  return applyDecorators(
    ApiOkResponse({
      description: fileDescription,
      content: { [contentType]: { schema: { type: 'string', format: 'binary' } } },
    }),
    ApiBadRequestResponse({
      type: ErrorResponseDto,
      description:
        'Invalid date range or a range longer than 366 days, scope filter id or minimum-duration parameter, a repeated parameter, or more than one scope filter.',
    }),
    ApiUnauthorizedResponse({
      type: ErrorResponseDto,
      description: 'Bearer token is missing, invalid, expired, or logged out.',
    }),
    ApiNotFoundResponse({
      type: ErrorResponseDto,
      description:
        'The selected scope element does not exist or is outside the user scope (same body for both).',
    }),
  );
}

/** Query parameters shared by GET /faults/indicators and its CSV and XLSX exports, in document order. */
function indicatorsQueries(): MethodDecorator[] {
  return [
    ApiQuery({
      name: 'from',
      required: false,
      type: String,
      description:
        'Inclusive start date-time (ISO 8601). Defaults to 30 days before "to".',
    }),
    ApiQuery({
      name: 'to',
      required: false,
      type: String,
      description:
        'Inclusive end date-time (ISO 8601). Defaults to the current server time.',
    }),
    ApiQuery({
      name: 'zone_id',
      required: false,
      type: Number,
      description: 'Optional zone id scope filter (intersected with user scope).',
    }),
    ApiQuery({
      name: 'substation_id',
      required: false,
      type: Number,
      description:
        'Optional substation id scope filter (intersected with user scope).',
    }),
    ApiQuery({
      name: 'circuit_id',
      required: false,
      type: Number,
      description:
        'Optional circuit id scope filter (intersected with user scope).',
    }),
    ApiQuery({
      name: 'node_id',
      required: false,
      type: String,
      description:
        'Optional node name scope filter (intersected with user scope).',
    }),
    ApiQuery({
      name: 'min_duration_filter',
      required: false,
      type: Boolean,
      description:
        'Enable minimum-duration filter (F-69). Defaults to false.',
    }),
    ApiQuery({
      name: 'min_duration_minutes',
      required: false,
      type: Number,
      description:
        'Optional positive threshold in minutes when min_duration_filter is active; defaults to FAULT_MIN_DURATION_MINUTES (1 minute).',
    }),
  ];
}

/**
 * GET /faults/indicators: the list applied in reverse keeps the parameter metadata exactly as it
 * was with one stacked @ApiQuery per parameter (decorators run bottom-up). Its document order then
 * follows the @Query() arguments of the method.
 */
function ApiIndicatorsQueries(): MethodDecorator {
  return applyDecorators(...indicatorsQueries().reverse());
}

/**
 * The exports take the whole query as one @Query() object, so the document order is the metadata
 * order: the list is applied as written.
 */
function ApiExportQueries(): MethodDecorator {
  return applyDecorators(...indicatorsQueries());
}

@Controller('faults')
@ApiTags('faults')
export class FaultsController {
  constructor(
    private readonly activeFaultsService: ActiveFaultsService,
    private readonly scopeService: ScopeService,
    private readonly faultIndicatorsService?: FaultIndicatorsService,
    private readonly historyReportService?: HistoryReportService,
  ) {}

  @Get()
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Active fuse-opening faults, loss-of-voltage alarms, SMAC phase alarms and device alerts (free fall, solar-panel failure, overload and imbalance) inside the authenticated user scope (US10: F-47, F-48, F-49, F-50, NF-09; US16: F-47; US18: F-47).',
    description:
      'Fuse openings of the same fuse set whose opening instants are less than the grouping window apart (FAULT_GROUPING_WINDOW_MINUTES, 5 by default) form one fault, classified as single-, two- or three-phase by distinct canonical phases. A fault is open while any phase has not reported a close. Loss of voltage (NO_VOLTAGE, one entry per fuse) and SMAC phase alarms (PHASE_LOSS, PHASE_OUT_OF_RANGE, one entry per transformer channel) are never grouped: each is active from the first SET after its last CLEAR until the next CLEAR. Only open entries are listed, ordered by severity (F-57): the faults with the most affected clients first and, with equal client counts, the oldest first; a null client count (unknown, and every source alarm for now) counts as 0 for this order only. Device alerts are also one entry per source, never grouped: FREE_FALL (a Falcon fuse with a 13xx01 SET or MSG event, until a later reading reports is_free_fall_alarm false), SOLAR_PANEL_FAILURE (a Falcon fuse whose last is_solar_panel_alarm is true) and OVERLOAD_UNBALANCE (one per SMAC transformer whose last load_percent, vuf_percent or cuf_percent is above its threshold: SMAC_OVERLOAD_PERCENT 90 and SMAC_VOLTAGE_UNBALANCE_PERCENT 2 by default; SMAC_CURRENT_UNBALANCE_PERCENT has no approved value yet (TD-10), so current imbalance is not reported until it is set). A missing (null) reading never raises or clears a device alert. The fuse-opening, voltage and phase alerts come from the alarms table only: a fuse or transformer whose telemetry shows a problem but whose alarms do not is not listed. The scope is node-level.',
  })
  @ApiOkResponse({
    type: ActiveFaultsResponseDto,
    description:
      'Open faults and alarms in scope; an empty list when there are none.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'Bearer token is missing, invalid, expired, or logged out.',
  })
  async findActive(@Req() request: Request) {
    const scope = await this.scopeService.resolve(userIdOf(request));

    return this.activeFaultsService.activeFaults(scope);
  }

  @Get('resolved')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Resolved fuse-opening faults, loss-of-voltage alarms and SMAC phase alarms inside the authenticated user scope (US16: F-60, F-61, F-62, F-63).',
    description:
      'Lists only the faults and alarms resolved within the selected window (last hour or last day), ordered by resolution time newest first (F-62), with total duration from activation to resolution (F-63).',
  })
  @ApiQuery({
    name: 'window',
    required: false,
    enum: [...RESOLVED_WINDOWS],
    description:
      'Resolution time window: 1h (last hour) or 24h / 1d (last day). Defaults to 24h.',
  })
  @ApiOkResponse({
    type: ActiveFaultsResponseDto,
    description:
      'Resolved faults and alarms in scope within the window, newest resolution first (F-62).',
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'window is not one of 1h, 24h or 1d.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'Bearer token is missing, invalid, expired, or logged out.',
  })
  async findResolved(
    @Req() request: Request,
    @Query('window') window?: string,
  ) {
    const parsedWindow = parseResolvedWindow(window);
    const scope = await this.scopeService.resolve(userIdOf(request));

    return this.activeFaultsService.resolvedFaults(scope, parsedWindow);
  }

  @Get('indicators')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Historical fault indicators and rankings: counts by substation and circuit, node and longest-fault rankings, and average/maximum duration with minimum-duration filter (US21 · SCRUM-285, SCRUM-286: F-68, F-69, F-70, NF-10).',
    description:
      'Aggregates grouped fuse-opening faults within the selected date range and hierarchical scope (always intersected with the authenticated user scope, F-10 / F-65). When min_duration_filter=true, only faults strictly longer than the threshold (min_duration_minutes or FAULT_MIN_DURATION_MINUTES, default 1 minute) are included in counts, rankings, and average/maximum duration, and minimum_duration_filter.active is returned as true.',
  })
  @ApiIndicatorsQueries()
  @ApiOkResponse({
    type: FaultIndicatorsResponseDto,
    description:
      'Fault counts per substation and circuit, node/longest-fault rankings, and duration summary.',
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'Invalid date range, scope filter id, or minimum-duration query parameter.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'Bearer token is missing, invalid, expired, or logged out.',
  })
  async getIndicators(
    @Req() request: Request,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('zone_id') zoneId?: string,
    @Query('substation_id') substationId?: string,
    @Query('circuit_id') circuitId?: string,
    @Query('node_id') nodeId?: string,
    @Query('min_duration_filter') minDurationFilter?: string,
    @Query('min_duration_minutes') minDurationMinutes?: string,
  ): Promise<FaultIndicatorsResponseDto> {
    const parsedQuery = parseIndicatorsQuery({
      from,
      to,
      zoneId,
      substationId,
      circuitId,
      nodeId,
      minDurationFilter,
      minDurationMinutes,
    });
    const scope = await this.scopeService.resolve(userIdOf(request));

    return (
      this.faultIndicatorsService as FaultIndicatorsService
    ).getIndicators(scope, parsedQuery);
  }

  @Get('indicators/csv')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'CSV export of the historical fault report: header, indicators and every fault (US25 · SCRUM-327: F-76, F-78, F-79, F-80).',
    description: `${EXPORT_DESCRIPTION} CSV: UTF-8 with byte order mark, comma separated, CRLF line ends, text always quoted; a text cell that a spreadsheet would evaluate (starting with = + - @, also after spaces, or with a tab or CR) is prefixed with an apostrophe. ` +
      'Spreadsheet use: the CSV is meant for data tools; for Microsoft Excel use the XLSX. When Excel opens this CSV ' +
      'directly, it converts digit-only text such as node codes to numbers (0000400009 becomes 400009), it shows the ' +
      'protective apostrophe as part of the text, and with a regional list separator other than the comma (for ' +
      'example Spanish (Colombia), which uses ;) it may put each line in a single column. The format stays standard ' +
      'comma-separated CSV.',
  })
  @ApiExportQueries()
  @ApiExportResponses(
    CSV_CONTENT_TYPE,
    'CSV file (text/csv; charset=utf-8) sent as an attachment: header and indicators block, an empty line, then the fault table.',
  )
  async downloadIndicatorsCsv(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<StreamableFile> {
    const report = await this.historyReport(request, query);
    return new StreamableFile(Buffer.from(reportCsv(report), 'utf8'), {
      type: CSV_CONTENT_TYPE,
      disposition: attachment(reportFileName(report, 'csv')),
    });
  }

  @Get('indicators/xlsx')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'XLSX export of the historical fault report: header, indicators, every fault and the breakdowns (US25 · SCRUM-327: F-76, F-78, F-79, F-80).',
    description: `${EXPORT_DESCRIPTION} XLSX sheets (Spanish names): Reporte (header and indicators), Fallas (the same columns and rows as the CSV), Por subestación, Por circuito and Ranking de nodos. Numbers are numeric cells and text is string cells, never formulas, so identifiers keep their leading zeros.`,
  })
  @ApiExportQueries()
  @ApiExportResponses(
    XLSX_CONTENT_TYPE,
    `XLSX workbook (${XLSX_CONTENT_TYPE}) sent as an attachment.`,
  )
  async downloadIndicatorsXlsx(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<StreamableFile> {
    const report = await this.historyReport(request, query);
    return new StreamableFile(Buffer.from(reportXlsx(report)), {
      type: XLSX_CONTENT_TYPE,
      disposition: attachment(reportFileName(report, 'xlsx')),
    });
  }

  @Get('indicators/pdf')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'PDF report of the historical analysis: header, indicators and charts (US26 · SCRUM-329: F-77, F-78, F-79, F-80).',
    description: PDF_DESCRIPTION,
  })
  @ApiExportQueries()
  @ApiExportResponses(
    PDF_CONTENT_TYPE,
    'PDF document (application/pdf, A4) sent as an attachment.',
  )
  async downloadIndicatorsPdf(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<StreamableFile> {
    const { userId, scope, parsedQuery } = await this.exportRequest(
      request,
      query,
    );
    const data = await (
      this.historyReportService as HistoryReportService
    ).buildPdfData(userId, scope, parsedQuery);
    return new StreamableFile(await reportPdf(data), {
      type: PDF_CONTENT_TYPE,
      disposition: attachment(reportFileName(data, 'pdf')),
    });
  }

  /**
   * The report of an export request: the indicators query rules (parseIndicatorsQuery), then
   * HistoryReportService for scope, faults, metadata and coverage. It is complete before any file
   * is written, so every error keeps its JSON body.
   */
  private async historyReport(
    request: Request,
    query: Readonly<Record<string, unknown>>,
  ): Promise<HistoryReport> {
    const { userId, scope, parsedQuery } = await this.exportRequest(
      request,
      query,
    );
    return (this.historyReportService as HistoryReportService).build(
      userId,
      scope,
      parsedQuery,
    );
  }

  /** Parsing and range check (400) of an export request, then the user scope: before any read. */
  private async exportRequest(
    request: Request,
    query: Readonly<Record<string, unknown>>,
  ) {
    const parsedQuery = parseIndicatorsQuery(exportQueryParameters(query));
    assertExportRange(parsedQuery);
    const userId = userIdOf(request);
    const scope = await this.scopeService.resolve(userId);
    return { userId, scope, parsedQuery };
  }
}

/** The indicators parameters of an export query; a repeated parameter is a 400. */
function exportQueryParameters(
  query: Readonly<Record<string, unknown>>,
): Parameters<typeof parseIndicatorsQuery>[0] {
  const single = (name: string): string | undefined => {
    const value = query[name];
    if (value === undefined || typeof value === 'string') return value;
    throw new BadRequestException(`${name} must be a single value`);
  };
  return {
    from: single('from'),
    to: single('to'),
    zoneId: single('zone_id'),
    substationId: single('substation_id'),
    circuitId: single('circuit_id'),
    nodeId: single('node_id'),
    minDurationFilter: single('min_duration_filter'),
    minDurationMinutes: single('min_duration_minutes'),
  };
}

/**
 * Exports only: the range limit of GET /history (MAX_RANGE_DAYS, same rule and message), so a report
 * stays within the longest period the frontend offers (366 inclusive days). Checked before any read.
 * GET /faults/indicators keeps accepting any range.
 */
function assertExportRange(query: FaultIndicatorsQuery): void {
  if (query.to.getTime() - query.from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new BadRequestException(
      `The range between from and to must not exceed ${MAX_RANGE_DAYS} days`,
    );
  }
}

function attachment(fileName: string): string {
  return `attachment; filename="${fileName}"`;
}

function parseResolvedWindow(window: string | undefined): ResolvedWindow {
  if (window === undefined || window === '') {
    return '24h';
  }
  if ((RESOLVED_WINDOWS as readonly string[]).includes(window)) {
    return window as ResolvedWindow;
  }
  throw new BadRequestException(
    `window must be one of: ${RESOLVED_WINDOWS.join(', ')}`,
  );
}

function parseIndicatorsQuery(raw: {
  from?: string;
  to?: string;
  zoneId?: string;
  substationId?: string;
  circuitId?: string;
  nodeId?: string;
  minDurationFilter?: string;
  minDurationMinutes?: string;
}): FaultIndicatorsQuery {
  const now = new Date();
  const to =
    raw.to === undefined || raw.to === '' ? now : parseIsoDate('to', raw.to);
  const from =
    raw.from === undefined || raw.from === ''
      ? new Date(to.getTime() - DEFAULT_INDICATORS_RANGE_DAYS * DAY_MS)
      : parseIsoDate('from', raw.from);

  if (from.getTime() > to.getTime()) {
    throw new BadRequestException('from must be earlier than or equal to to');
  }

  return {
    from,
    to,
    zoneId: parseOptionalPositiveInt('zone_id', raw.zoneId),
    substationId: parseOptionalPositiveInt('substation_id', raw.substationId),
    circuitId: parseOptionalPositiveInt('circuit_id', raw.circuitId),
    nodeId:
      raw.nodeId === undefined || raw.nodeId.trim() === ''
        ? undefined
        : raw.nodeId.trim(),
    minDurationFilter: parseOptionalMinDurationFilter(raw.minDurationFilter),
    minDurationMinutes: parseOptionalMinDurationMinutes(raw.minDurationMinutes),
  };
}

function parseIsoDate(name: string, value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${name} must be a valid ISO 8601 date-time`);
  }
  return parsed;
}

function parseOptionalPositiveInt(
  name: string,
  value: string | undefined,
): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (!/^\d+$/.test(value)) {
    throw new BadRequestException(`${name} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new BadRequestException(`${name} must be a positive integer`);
  }
  return parsed;
}



/** User id from the verified token, or 401 (same rule as NodesController; the guard checked the signature). */
function userIdOf(request: Request): number {
  const userId: unknown = (request as Request & { user?: { sub?: unknown } })
    .user?.sub;

  if (
    typeof userId !== 'number' ||
    !Number.isSafeInteger(userId) ||
    userId <= 0
  ) {
    throw new UnauthorizedException('Invalid user identity');
  }

  return userId;
}
