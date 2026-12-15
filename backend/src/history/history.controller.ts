import {
  Controller,
  Get,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
  applyDecorators,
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
import { ScopeService } from '../scope/scope.service';
import { HistoryResponseDto } from './dto/history.dto';
import { TransformerHistoryIndicatorsResponseDto } from './dto/transformer-indicators.dto';
import {
  HISTORY_QUERY_PARAMETERS,
  MAX_NODE_NAME_LENGTH,
  MAX_SELECTED_ELEMENTS,
  TRANSFORMER_HISTORY_QUERY_PARAMETERS,
  type RawHistoryQuery,
  parseHistoryQuery,
  parseTransformerHistoryQuery,
} from './history-params';
import { HistoryService } from './history.service';

/** zones.id, substations.id and circuits.id are PostgreSQL `integer` (int4) columns. */
const ID_ITEM_SCHEMA = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 2_147_483_647,
} as const;

/** Repeatable filter: `?circuit_id=1&circuit_id=2` (form style, exploded). */
const repeatable = (items: object) =>
  ({
    required: false,
    style: 'form',
    explode: true,
    schema: { type: 'array', items, maxItems: MAX_SELECTED_ELEMENTS },
  }) as const;

const NOT_FOUND_EXAMPLE = {
  statusCode: 404,
  message: 'Selected scope element not found',
  error: 'Not Found',
};

const badRequest = (message: string) => ({
  statusCode: 400,
  message,
  error: 'Bad Request',
});

function badRequestDescription(allowed: readonly string[]): string {
  return `A query parameter other than ${allowed.join(', ')} was sent (including node_id or bracket forms such as circuit_id[]); from or to is missing, repeated or not an ISO 8601 instant with an offset; from is not earlier than to; the range exceeds 366 days; an id filter is not a positive int4 integer; a node name is empty or longer than ${MAX_NODE_NAME_LENGTH} characters; more than ${MAX_SELECTED_ELEMENTS} elements are selected in total; or a minimum-duration parameter is invalid.`;
}

function badRequestExamples(allowed: readonly string[]) {
  return {
    unknownParameter: {
      summary: 'Unknown parameter (node_id instead of node)',
      value: badRequest(
        `Unknown query parameter "node_id". Allowed parameters: ${allowed.join(', ')}`,
      ),
    },
    invalidInstant: {
      summary: 'from without a time zone offset',
      value: badRequest(
        'from must be an ISO 8601 date-time with a time zone offset, for example 2026-10-21T00:00:00-05:00',
      ),
    },
    rangeTooLong: {
      summary: 'Range longer than 366 days',
      value: badRequest(
        'The range between from and to must not exceed 366 days',
      ),
    },
    invalidId: {
      summary: 'Id filter that is not a positive integer',
      value: badRequest('circuit_id must be a positive integer id'),
    },
  };
}

/** Shared Swagger query parameters and 400/401/404 responses for historical endpoints. */
function ApiHistoryQueryDocs(allowed: readonly string[]) {
  return applyDecorators(
    ApiBearerAuth(),
    ApiQuery({
      name: 'from',
      required: true,
      type: String,
      format: 'date-time',
      example: '2026-10-21T00:00:00-05:00',
      description:
        'Inclusive start of the range: an ISO 8601 instant with a time zone offset (Z or +/-hh:mm).',
    }),
    ApiQuery({
      name: 'to',
      required: true,
      type: String,
      format: 'date-time',
      example: '2026-11-20T00:00:00-05:00',
      description:
        'Exclusive end of the range: an ISO 8601 instant with a time zone offset, later than from and at most 366 days after it.',
    }),
    ApiQuery({
      name: 'zone_id',
      ...repeatable(ID_ITEM_SCHEMA),
      description:
        'Zone id (zones.id, a positive int4). Repeat the parameter to select several zones: ?zone_id=1&zone_id=2. The 100-element limit counts all four filters together.',
    }),
    ApiQuery({
      name: 'substation_id',
      ...repeatable(ID_ITEM_SCHEMA),
      description:
        'Substation id (substations.id, a positive int4). Repeat the parameter to select several substations. The 100-element limit counts all four filters together.',
    }),
    ApiQuery({
      name: 'circuit_id',
      ...repeatable(ID_ITEM_SCHEMA),
      description:
        'Circuit id (circuits.id, a positive int4). Repeat the parameter to select several circuits: ?circuit_id=1&circuit_id=2. The 100-element limit counts all four filters together.',
    }),
    ApiQuery({
      name: 'node',
      ...repeatable({
        type: 'string',
        minLength: 1,
        maxLength: MAX_NODE_NAME_LENGTH,
      }),
      description:
        'Node name (nodes.name), case-sensitive and used as given. Repeat the parameter to select several nodes. The 100-element limit counts all four filters together.',
    }),
    ApiBadRequestResponse({
      type: ErrorResponseDto,
      description: badRequestDescription(allowed),
      examples: badRequestExamples(allowed),
    }),
    ApiUnauthorizedResponse({
      type: ErrorResponseDto,
      description: 'Bearer token is missing, invalid, expired, or logged out.',
    }),
    ApiNotFoundResponse({
      type: ErrorResponseDto,
      description:
        'A selected element does not exist, has no overlap with the scope of the user, or a filter was sent by a user with no scope. The body is identical in all these cases.',
      example: NOT_FOUND_EXAMPLE,
    }),
  );
}

/**
 * SCRUM-283 · US20 (F-64, F-65, F-66), SCRUM-323 (F-71) & SCRUM-331 · US28 (F-52, F-53, F-54, NF-10):
 * GET /history and GET /history/transformers. The query is parsed and validated first (a 400 never
 * touches the database), then the scope of the user in the token is resolved.
 */
@Controller('history')
@ApiTags('history')
export class HistoryController {
  constructor(
    private readonly historyService: HistoryService,
    private readonly scopeService: ScopeService,
  ) {}

  @Get()
  @UseGuards(AuthGuard)
  @ApiHistoryQueryDocs(HISTORY_QUERY_PARAMETERS)
  @ApiQuery({
    name: 'min_duration_filter',
    required: false,
    type: Boolean,
    example: false,
    description:
      'Optional minimum-duration filter (F-52, F-53, F-54). When false or omitted, momentary openings are counted. When true, only fuse faults strictly longer than the threshold (min_duration_minutes or FAULT_MIN_DURATION_MINUTES, NF-10) are included in fuse_faults and phase_distribution, and minimum_duration_filter.active is true.',
  })
  @ApiQuery({
    name: 'min_duration_minutes',
    required: false,
    type: Number,
    example: 1,
    description:
      'Optional positive threshold in minutes when min_duration_filter is active; defaults to FAULT_MIN_DURATION_MINUTES (1 minute, NF-10).',
  })
  @ApiOperation({
    summary:
      'Historical series of fuse faults and loss-of-voltage alarms inside the authenticated user scope (US20: F-64, F-65, F-66; US28: F-52, F-53, F-54, NF-10).',
    description:
      'Counts fuse-opening faults and loss-of-voltage alarms per time bucket over the half-open range [from, to). Momentary openings count when min_duration_filter is off (F-52). When min_duration_filter=true, fuse faults whose duration is less than or equal to the threshold (min_duration_minutes or FAULT_MIN_DURATION_MINUTES, default 1 minute, NF-10) are excluded from series[].fuse_faults, totals.fuse_faults, and phase_distribution, and minimum_duration_filter.active is returned as true (F-53, F-54). Only the parameters from, to, zone_id, substation_id, circuit_id, node, min_duration_filter and min_duration_minutes are accepted: any other parameter is rejected with 400.',
  })
  @ApiOkResponse({
    type: HistoryResponseDto,
    description:
      'Series of fuse faults and loss-of-voltage alarms per bucket, with totals, phase distribution, and minimum-duration filter status for the selected area inside the scope.',
  })
  async findHistory(
    @Req() request: Request,
    @Query() rawQuery: RawHistoryQuery,
  ): Promise<HistoryResponseDto> {
    const query = parseHistoryQuery(rawQuery ?? {});
    const scope = await this.scopeService.resolve(userIdOf(request));

    return this.historyService.history(scope, query);
  }

  @Get('transformers')
  @UseGuards(AuthGuard)
  @ApiHistoryQueryDocs(TRANSFORMER_HISTORY_QUERY_PARAMETERS)
  @ApiOperation({
    summary:
      'Scoped historical transformer load and voltage/current imbalance indicators (SCRUM-323: F-71).',
    description:
      'Aggregates SMAC load_percent, vuf_percent, and cuf_percent records (smac_vc_values) over the half-open period [from, to) for the authorized transformers in scope. Uses the same date/scope query parameters, Bogota calendar bucketing (day <= 62 days, otherwise week), scope intersection, device-level isolation, and 400/404 semantics as GET /history. Values are read by stable trafos.custom_id (F-75) and never recomputed (TD-08); missing values remain null and are never coerced to 0. Threshold exceedances use the live NF-22 settings (SMAC_OVERLOAD_PERCENT, SMAC_VOLTAGE_UNBALANCE_PERCENT, SMAC_CURRENT_UNBALANCE_PERCENT).',
  })
  @ApiOkResponse({
    type: TransformerHistoryIndicatorsResponseDto,
    description:
      'Scoped period summary, Bogota day/week series, and per-transformer load and voltage/current imbalance indicators.',
  })
  async findTransformerIndicators(
    @Req() request: Request,
    @Query() rawQuery: RawHistoryQuery,
  ): Promise<TransformerHistoryIndicatorsResponseDto> {
    const query = parseTransformerHistoryQuery(rawQuery ?? {});
    const scope = await this.scopeService.resolve(userIdOf(request));

    return this.historyService.transformerIndicators(scope, query);
  }
}

/** User id from the verified token, or 401 (same rule as FaultsController; the guard checked the signature). */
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
