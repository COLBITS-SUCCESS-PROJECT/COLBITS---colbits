/** FE-C04: one question to the assistant through the authenticated HTTP client. */
import { useMutation, type UseMutationResult } from '@tanstack/react-query'
import { askChat } from '../api/chat.api'
import type { ChatAnswerDto } from '../api/chat.dto'

export function useChatMutation(): UseMutationResult<ChatAnswerDto, Error, string> {
  return useMutation({ mutationFn: askChat, retry: false })
}
