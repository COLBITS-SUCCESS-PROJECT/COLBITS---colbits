/** SPEC-CHAT · Calls of the assistant: ask a question and download the Excel it offers. */
import { httpClient } from '@/services/http/httpClient'
import type { ChatAnswerDto, ChatDownloadDto, ChatRequestDto } from './chat.dto'

export const CHAT_ENDPOINT = '/chat'
export const CHAT_EXPORT_PREFIX = '/chat/export/'
export const MAX_MESSAGE_LENGTH = 300

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function askChat(message: string): Promise<ChatAnswerDto> {
  const body: ChatRequestDto = { message }
  return httpClient<ChatAnswerDto>(CHAT_ENDPOINT, { method: 'POST', body })
}

/**
 * FE-C06: the file is fetched with the token (never a bare link) and saved from a Blob. Only paths of
 * the chat export are followed, whatever the answer says.
 */
export async function downloadChatFile(download: ChatDownloadDto): Promise<void> {
  if (!download.path.startsWith(CHAT_EXPORT_PREFIX)) throw new Error('Unexpected download path')
  const blob = await httpClient<Blob>(download.path, { responseType: 'blob' })
  if (!blob?.size || blob.type.split(';')[0] !== XLSX_TYPE) throw new Error('Invalid file')

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = download.filename
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }
}
