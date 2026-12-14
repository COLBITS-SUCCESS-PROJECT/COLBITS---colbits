import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Req,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { XLSX_CONTENT_TYPE } from '../faults/report/report-xlsx';
import { ScopeService } from '../scope/scope.service';
import type { DeviceSelection } from './chat-device';
import { ChatService, type DevicesExportFilter } from './chat.service';
import {
  ChatAnswerDto,
  ChatRequestDto,
  MAX_MESSAGE_LENGTH,
} from './dto/chat-answer.dto';

const ASK_DESCRIPTION =
  'Rule-based assistant (SPEC-CHAT, RF-IA): answers in Spanish a fixed set of questions about the user scope ' +
  '(Falcon and SMAC count, nodes with them, their list and Excel, inactive devices, faults and fuse openings, ' +
  'transformer overload, imbalance and phase alarms in a period). ' +
  'No language model and no free queries: the question is matched with fixed rules and every figure comes from the ' +
  'same services as the views (F-85), inside the user scope (F-86, RF-IA-06). Read-only (F-87). Always 200 with an ' +
  'answer, also when the question is not understood (intent NO_ENTENDIDO); 400 only for an empty message or one ' +
  `longer than ${MAX_MESSAGE_LENGTH} characters.`;

@Controller('chat')
@UseGuards(AuthGuard)
@ApiTags('chat')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  type: ErrorResponseDto,
  description: 'Bearer token is missing, invalid, or expired.',
})
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly scopeService: ScopeService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Ask the assistant (SPEC-CHAT · F-81 to F-88).', description: ASK_DESCRIPTION })
  @ApiOkResponse({ type: ChatAnswerDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Empty message or longer than 300 characters.' })
  async ask(@Req() request: Request, @Body() body: ChatRequestDto): Promise<ChatAnswerDto> {
    const message = messageOf(body);
    const userId = userIdOf(request);
    const scope = await this.scopeService.resolve(userId);
    return this.chatService.answer(userId, scope, message);
  }

  @Get('export/devices-by-node')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Excel of devices per node of an area (SPEC-CHAT §6.5, §13.1 · F-78, F-80).',
    description:
      'Sheets: Reporte (requested by, generated at, area), Falcons por nodo, SMAC por nodo or Dispositivos por nodo ' +
      '(node, circuit, substation, one count per device type) and Detalle (node, type, element, device). device is ' +
      'falcon, smac or all (default). At most one of zone_id, substation_id, circuit_id and node (400 otherwise); none ' +
      'means the whole scope. An element that does not exist or is outside the scope gives a valid file with zero rows.',
  })
  @ApiQuery({ name: 'device', required: false, enum: ['falcon', 'smac', 'all'] })
  @ApiQuery({ name: 'zone_id', required: false, type: Number })
  @ApiQuery({ name: 'substation_id', required: false, type: Number })
  @ApiQuery({ name: 'circuit_id', required: false, type: Number })
  @ApiQuery({ name: 'node', required: false, type: String })
  @ApiProduces(XLSX_CONTENT_TYPE)
  @ApiOkResponse({ description: `XLSX workbook (${XLSX_CONTENT_TYPE}) sent as an attachment.` })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'Invalid device, or invalid or more than one area parameter.',
  })
  async exportDevicesByNode(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<StreamableFile> {
    const filter = exportFilterOf(query);
    const device = exportDeviceOf(query);
    const userId = userIdOf(request);
    const scope = await this.scopeService.resolve(userId);
    const file = await this.chatService.devicesByNodeXlsx(userId, scope, filter, device);
    return new StreamableFile(Buffer.from(file.content), {
      type: XLSX_CONTENT_TYPE,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}

/** §7.1: 1 to 300 characters after trimming. */
export function messageOf(body: unknown): string {
  const message = (body as { message?: unknown } | undefined)?.message;
  if (typeof message !== 'string') {
    throw new BadRequestException('message must be a string');
  }
  const trimmed = message.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new BadRequestException(`message must have 1 to ${MAX_MESSAGE_LENGTH} characters`);
  }
  return trimmed;
}

const EXPORT_DEVICES: Record<string, DeviceSelection> = {
  falcon: 'FALCON',
  smac: 'SMAC',
  all: 'ALL',
};

/** §13.1: falcon, smac or all; missing or empty means all. */
export function exportDeviceOf(query: Readonly<Record<string, unknown>>): DeviceSelection {
  const value = query.device;
  if (value === undefined || value === '') return 'ALL';
  if (typeof value !== 'string' || !Object.hasOwn(EXPORT_DEVICES, value)) {
    throw new BadRequestException('device must be falcon, smac or all');
  }
  return EXPORT_DEVICES[value];
}

/** §6.5: at most one area parameter; ids are positive integers, the node a non-empty name. */
export function exportFilterOf(query: Readonly<Record<string, unknown>>): DevicesExportFilter | null {
  const given = (
    [
      ['zone_id', 'ZONE'],
      ['substation_id', 'SUBSTATION'],
      ['circuit_id', 'CIRCUIT'],
      ['node', 'NODE'],
    ] as const
  ).filter(([key]) => query[key] !== undefined && query[key] !== '');

  if (given.length === 0) return null;
  if (given.length > 1) {
    throw new BadRequestException('At most one of zone_id, substation_id, circuit_id and node');
  }

  const [key, type] = given[0];
  const value = query[key];
  if (typeof value !== 'string') throw new BadRequestException(`${key} must be given once`);
  if (type === 'NODE') {
    if (value.trim().length === 0 || value.length > 64) {
      throw new BadRequestException('node must be a node name');
    }
    return { type, id: value.trim() };
  }
  if (!/^\d{1,9}$/.test(value) || Number(value) <= 0) {
    throw new BadRequestException(`${key} must be a positive integer`);
  }
  return { type, id: Number(value) };
}

function userIdOf(request: Request): number {
  const userId: unknown = (request as Request & { user?: { sub?: unknown } }).user?.sub;
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
    throw new UnauthorizedException('Invalid user identity');
  }
  return userId;
}
