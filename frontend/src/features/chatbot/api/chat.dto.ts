/** SPEC-CHAT §7 · Contract of POST /chat (backend/src/chat/dto/chat-answer.dto.ts). */

export type ChatIntent =
  | 'SOLICITUD_ESCRITURA'
  | 'AYUDA'
  | 'SOBRECARGA_PERIODO'
  | 'DESBALANCE_PERIODO'
  | 'ALARMAS_FASE_PERIODO'
  | 'EXCEL_DISPOSITIVOS_POR_NODO'
  | 'DISPOSITIVOS_INACTIVOS'
  | 'CONTAR_NODOS_CON_DISPOSITIVO'
  | 'LISTAR_DISPOSITIVOS'
  | 'CONTAR_DISPOSITIVOS'
  | 'APERTURAS_PERIODO'
  | 'FALLAS_PERIODO'
  | 'NO_ENTENDIDO'

export type ChatStatus = 'OK' | 'NO_DATA' | 'NEEDS_CLARIFICATION' | 'NOT_UNDERSTOOD' | 'REFUSED'

export interface ChatRequestDto {
  message: string
}

export interface ChatTableDto {
  columns: string[]
  rows: string[][]
  total: number
  truncated: boolean
}

export interface ChatDownloadDto {
  path: string
  filename: string
}

export interface ChatAnswerDto {
  generated_at: string
  intent: ChatIntent
  status: ChatStatus
  /** Spanish; `**x**` marks the figure to emphasize. */
  text: string
  scope_label: string | null
  range: { from: string; to: string; label: string } | null
  table?: ChatTableDto
  node_names: string[]
  download: ChatDownloadDto | null
  suggestions: string[]
}
