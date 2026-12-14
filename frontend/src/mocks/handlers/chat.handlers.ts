/**
 * MSW handlers for the assistant (SPEC-CHAT). The real rules live in backend/src/chat; this mock only
 * gives a plausible answer per kind of question so the window works without the backend.
 */
import { http, HttpResponse } from 'msw'
import { CHAT_ENDPOINT, MAX_MESSAGE_LENGTH } from '@/features/chatbot/api/chat.api'
import type { ChatAnswerDto, ChatRequestDto } from '@/features/chatbot/api/chat.dto'
import { MOCK_SCOPES } from '../data/nodes.fixtures'
import { isTokenRevoked } from '../data/revokedTokens'
import { bearerToken } from './bearerToken'

const problem = (status: number, title: string, detail: string) =>
  HttpResponse.json({ title, detail, status }, { status })

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function chatAnswerFixture(message: string): ChatAnswerDto {
  const text = message.toLowerCase()
  const base: ChatAnswerDto = {
    generated_at: '2026-12-14T09:00:00-05:00',
    intent: 'CONTAR_DISPOSITIVOS',
    status: 'OK',
    text: 'Hay **6** Falcons instalados en toda tu red asignada.',
    scope_label: 'Toda tu red asignada',
    range: null,
    node_names: [],
    download: null,
    suggestions: ['Muéstrame el listado de Falcons en mi red'],
  }
  if (text.includes('listado') || text.includes('excel')) {
    return {
      ...base,
      intent: 'LISTAR_DISPOSITIVOS',
      text: 'Estos son los **2** Falcons instalados en toda tu red asignada.',
      table: {
        columns: ['Falcon', 'Fusible', 'Nodo', 'Circuito'],
        rows: [
          ['1301000001', '0000100001-R', '0000100001', 'CTO 1 (S/E NORTE 1)'],
          ['1301000002', '0000100001-S', '0000100001', 'CTO 1 (S/E NORTE 1)'],
        ],
        total: 2,
        truncated: false,
      },
      node_names: ['0000100001'],
      download: {
        path: '/chat/export/devices-by-node?device=falcon',
        filename: 'falcons-por-nodo.xlsx',
      },
      suggestions: [],
    }
  }
  if (text.includes('sobrecarga')) {
    return {
      ...base,
      intent: 'SOBRECARGA_PERIODO',
      text: 'Hoy **1** de 15 transformadores tuvo sobrecarga (carga mayor que 90 %) en toda tu red asignada.',
      range: { from: '2026-12-14T00:00:00-05:00', to: '2026-12-14T09:00:00-05:00', label: 'Hoy' },
      table: {
        columns: ['Transformador', 'Nodo', 'Circuito', 'Carga máx.', 'Lecturas sobre el umbral'],
        rows: [['0000200010-T1-2', '0000200010', 'CTO 2 (S/E NORTE 1)', '125,3 %', '3']],
        total: 1,
        truncated: false,
      },
      node_names: ['0000200010'],
      suggestions: ['¿Qué transformadores tuvieron desbalance hoy en mi red?'],
    }
  }
  if (text.includes('falla') || text.includes('apertura')) {
    return {
      ...base,
      intent: text.includes('falla') ? 'FALLAS_PERIODO' : 'APERTURAS_PERIODO',
      status: 'NO_DATA',
      text: 'No hay datos registrados para toda tu red asignada hoy.',
      range: { from: '2026-12-14T00:00:00-05:00', to: '2026-12-14T09:00:00-05:00', label: 'Hoy' },
      suggestions: [],
    }
  }
  return base
}

export const chatHandlers = [
  http.post(`*${CHAT_ENDPOINT}`, async ({ request }) => {
    const token = bearerToken(request)
    if (!(token in MOCK_SCOPES) || isTokenRevoked(token)) {
      return problem(401, 'Unauthorized', 'Missing or invalid access token')
    }
    const { message } = (await request.json()) as ChatRequestDto
    const trimmed = typeof message === 'string' ? message.trim() : ''
    if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) {
      return problem(400, 'Bad Request', 'message must have 1 to 300 characters')
    }
    return HttpResponse.json(chatAnswerFixture(trimmed))
  }),

  http.get('*/chat/export/devices-by-node', ({ request }) => {
    const token = bearerToken(request)
    if (!(token in MOCK_SCOPES) || isTokenRevoked(token)) {
      return problem(401, 'Unauthorized', 'Missing or invalid access token')
    }
    // A string body, not a Blob: jsdom's Blob is not a valid fetch body on every Node version (CI: 20).
    return new HttpResponse('PK mock xlsx', {
      headers: { 'Content-Type': XLSX_TYPE },
    })
  }),
]
