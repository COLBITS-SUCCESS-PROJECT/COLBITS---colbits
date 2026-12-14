import { ApiProperty } from '@nestjs/swagger';
import { CHAT_INTENTS, type ChatIntent } from '../chat-intents';

/** SPEC-CHAT §7 · Contract between the backend and the chat window. */

export const CHAT_STATUSES = [
  'OK',
  'NO_DATA',
  'NEEDS_CLARIFICATION',
  'NOT_UNDERSTOOD',
  'REFUSED',
] as const;
export type ChatStatus = (typeof CHAT_STATUSES)[number];

export const MAX_MESSAGE_LENGTH = 300;

export class ChatRequestDto {
  @ApiProperty({
    example: '¿Cuántos falcons hay en el circuito CTO 1 de la subestación S/E NORTE 1?',
    minLength: 1,
    maxLength: MAX_MESSAGE_LENGTH,
    description: 'The question, 1 to 300 characters after trimming.',
  })
  message: string;
}

export class ChatRangeDto {
  @ApiProperty({ example: '2026-12-14T00:00:00-05:00' })
  from: string;

  @ApiProperty({ example: '2026-12-14T09:12:00-05:00' })
  to: string;

  @ApiProperty({ example: 'Hoy' })
  label: string;
}

export class ChatTableDto {
  @ApiProperty({ type: [String], example: ['Falcon', 'Fusible', 'Nodo', 'Circuito'] })
  columns: string[];

  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'string' } },
    example: [['1301000001', '0000100001-R', '0000100001', 'CTO 1 (S/E NORTE 1)']],
    description: 'Cells already formatted as text (times in America/Bogota).',
  })
  rows: string[][];

  @ApiProperty({ example: 3, description: 'Rows of the full answer; more than rows.length when truncated.' })
  total: number;

  @ApiProperty({ example: false })
  truncated: boolean;
}

export class ChatDownloadDto {
  @ApiProperty({ example: '/chat/export/devices-by-node?device=falcon&circuit_id=1' })
  path: string;

  @ApiProperty({ example: 'falcons-por-nodo-circuito-cto1-se-norte-1-20261214-0912.xlsx' })
  filename: string;
}

export class ChatAnswerDto {
  @ApiProperty({ example: '2026-12-14T09:12:00-05:00' })
  generated_at: string;

  @ApiProperty({ enum: CHAT_INTENTS, example: 'LISTAR_DISPOSITIVOS' })
  intent: ChatIntent;

  @ApiProperty({ enum: CHAT_STATUSES, example: 'OK' })
  status: ChatStatus;

  @ApiProperty({
    example: 'Estos son los **3** Falcons instalados en el circuito CTO 1 de la subestación S/E NORTE 1.',
    description: 'Always Spanish. **x** marks the figure to emphasize.',
  })
  text: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Circuito CTO 1 (S/E NORTE 1)',
    description: 'What was queried; null only for help, not understood and refused.',
  })
  scope_label: string | null;

  @ApiProperty({ type: () => ChatRangeDto, nullable: true })
  range: ChatRangeDto | null;

  @ApiProperty({ type: () => ChatTableDto, required: false })
  table?: ChatTableDto;

  @ApiProperty({ type: [String], example: ['0000100001'] })
  node_names: string[];

  @ApiProperty({ type: () => ChatDownloadDto, nullable: true })
  download: ChatDownloadDto | null;

  @ApiProperty({ type: [String], maxItems: 4 })
  suggestions: string[];
}
