/**
 * SPEC-CHAT §8 · Rule-based assistant window. The messages and the draft live only in this component
 * (the current session, FE-C02); the backend interprets the question and writes the answer (FE-C10).
 */
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, IconButton } from '@/design-system/atoms'
import { MAX_MESSAGE_LENGTH } from '../api/chat.api'
import type { ChatAnswerDto } from '../api/chat.dto'
import { useChatMutation } from '../hooks/useChatMutation'
import { ChatAnswer } from './ChatAnswer'
import { ChatBubble } from './ChatBubble'

/**
 * FE-C07 (SPEC-CHAT §13.4): the starting questions, half Falcon and half SMAC. The backend understands
 * Spanish only, so the question sent is always the Spanish one; the chip shows it in the user's language.
 */
const STARTERS = [
  { key: 'falcons', question: '¿Cuántos Falcons hay en mi red?' },
  { key: 'smacs', question: '¿Cuántos SMAC hay en mi red?' },
  { key: 'inactive', question: '¿Qué dispositivos están inactivos?' },
  { key: 'faults', question: '¿Qué fallas hubo hoy?' },
  { key: 'overload', question: '¿Qué transformadores tuvieron sobrecarga hoy?' },
  { key: 'phaseAlarms', question: '¿Qué alarmas de fase hubo hoy?' },
] as const

export const STARTER_QUESTIONS = STARTERS.map(({ question }) => question)

type ChatMessage =
  | { id: number; kind: 'question'; text: string }
  | { id: number; kind: 'answer'; answer: ChatAnswerDto }
  | { id: number; kind: 'error' }

/** A message before it gets its id (Omit applied to each member of the union). */
type NewChatMessage = ChatMessage extends infer M
  ? M extends unknown
    ? Omit<M, 'id'>
    : never
  : never

interface ChatbotWindowProps {
  anchor?: HTMLElement | null
  open: boolean
  onClose: () => void
}

function SuggestionChips({
  questions,
  disabled,
  label,
  onPick,
  textOf = (question) => question,
}: Readonly<{
  questions: readonly string[]
  disabled: boolean
  label: string
  onPick: (question: string) => void
  /** Text shown on the chip, when it differs from the question that is sent. */
  textOf?: (question: string) => string
}>) {
  if (questions.length === 0) return null
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {questions.map((question) => (
        <li key={question}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(question)}
            className="rounded-full border border-border-strong bg-bg-surface px-3 py-1 text-left text-xs text-action-link enabled:hover:bg-bg-surface-alt disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-border-focus"
          >
            {textOf(question)}
          </button>
        </li>
      ))}
    </ul>
  )
}

export function ChatbotWindow({ open, onClose, anchor }: Readonly<ChatbotWindowProps>) {
  const { t } = useTranslation('chatbot')
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const nextId = useRef(0)
  const logRef = useRef<HTMLDivElement>(null)
  const chat = useChatMutation()
  const pending = chat.isPending

  // FE-C12: start at the greeting, then follow the newest message.
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = messages.length ? log.scrollHeight : 0
  }, [messages, pending, open])

  if (!open) return null

  const add = (message: NewChatMessage) =>
    setMessages((current) => [...current, { ...message, id: nextId.current++ }])

  const send = (text: string) => {
    const question = text.trim()
    if (question.length === 0 || pending) return
    add({ kind: 'question', text: question })
    setDraft('')
    chat.mutate(question, {
      onSuccess: (answer) => add({ kind: 'answer', answer }),
      // FE-C09: the question goes back to the field, ready to send again.
      onError: () => {
        add({ kind: 'error' })
        setDraft(question)
      },
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send(draft)
    }
  }

  const lastAnswerId = [...messages].reverse().find((message) => message.kind === 'answer')?.id

  const panel = (
    <aside
      aria-label={t('title')}
      className={`pointer-events-auto absolute z-20 flex max-w-[22rem] flex-col overflow-hidden rounded-2xl border border-border-default bg-bg-surface shadow-card ${
        anchor
          ? 'right-0 bottom-14 w-full max-h-[min(34rem,calc(100%-4.5rem))]'
          : 'right-4 bottom-18 w-[calc(100%-2rem)] max-h-[min(34rem,calc(100%-5.5rem))]'
      }`}
    >
      <section
        id="assistant-panel"
        role="dialog"
        aria-labelledby="assistant-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }}
        className="flex min-h-0 w-full flex-1 flex-col bg-bg-surface"
      >
        <header className="flex shrink-0 items-center gap-3 bg-nav-bg px-4 py-2 text-nav-text-active">
          <Icon name="chat" size="xl" />
          <h2 id="assistant-title" className="flex-1 text-base font-semibold">
            {t('title')}
          </h2>
          <IconButton autoFocus label={t('close')} icon="minus" onClick={onClose} tone="inverse" />
        </header>
        <div
          ref={logRef}
          role="log"
          aria-live="polite"
          aria-label={t('conversation')}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain bg-bg-surface-alt p-4"
        >
          <ChatBubble speaker={t('title')}>
            <p>{t('greeting')}</p>
          </ChatBubble>
          {messages.length === 0 && (
            <SuggestionChips
              questions={STARTER_QUESTIONS}
              disabled={pending}
              label={t('suggestions')}
              onPick={send}
              textOf={(question) =>
                t(`starters.${STARTERS.find((starter) => starter.question === question)!.key}`)
              }
            />
          )}
          {messages.map((message) => {
            if (message.kind === 'question') {
              return (
                <ChatBubble key={message.id} outgoing speaker={t('me')}>
                  {message.text}
                </ChatBubble>
              )
            }
            if (message.kind === 'error') {
              return (
                <ChatBubble key={message.id} speaker={t('title')}>
                  <p role="alert">{t('error')}</p>
                </ChatBubble>
              )
            }
            return (
              <div key={message.id} className="flex flex-col gap-2">
                <ChatBubble speaker={t('title')}>
                  <ChatAnswer answer={message.answer} />
                </ChatBubble>
                {/* FE-C08: only the latest answer offers its follow-up questions. */}
                {message.id === lastAnswerId && (
                  <SuggestionChips
                    questions={message.answer.suggestions}
                    disabled={pending}
                    label={t('suggestions')}
                    onPick={send}
                  />
                )}
              </div>
            )
          })}
          {pending && (
            <output className="flex items-center gap-2 text-xs text-text-secondary">
              <Icon name="loader" size="sm" className="animate-spin" />
              {t('thinking')}
            </output>
          )}
        </div>
        <footer className="shrink-0 border-t border-border-default p-3">
          <div className="flex items-end gap-2">
            <textarea
              aria-label={t('input')}
              placeholder={t('placeholder')}
              rows={1}
              maxLength={MAX_MESSAGE_LENGTH}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              className="min-w-0 flex-1 resize-none rounded-lg border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-border-focus"
            />
            <IconButton
              icon="send"
              label={t('send')}
              disabled={draft.trim().length === 0 || pending}
              onClick={() => send(draft)}
            />
          </div>
        </footer>
      </section>
    </aside>
  )
  return anchor ? createPortal(panel, anchor) : panel
}
