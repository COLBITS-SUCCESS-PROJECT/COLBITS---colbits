/** Responsive bilingual chat preview. Draft text lives only in the current session. */
import { createPortal } from 'react-dom'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, IconButton } from '@/design-system/atoms'
import { ChatBubble } from './ChatBubble'

interface ChatbotWindowProps {
  anchor?: HTMLElement | null
  open: boolean
  onClose: () => void
}

export function ChatbotWindow({ open, onClose, anchor }: ChatbotWindowProps) {
  const { t } = useTranslation('chatbot')
  const [draft, setDraft] = useState('')
  if (!open) return null
  const panel = (
    <aside
      aria-label={t('title')}
      className={`absolute z-20 flex w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border-default bg-bg-surface shadow-card ${anchor ? 'bottom-full right-0 mb-2' : 'right-4 bottom-18'}`}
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
        className="flex max-h-[min(26rem,54dvh)] min-h-0 w-full flex-col overflow-auto bg-bg-surface"
      >
        <header className="flex shrink-0 items-center gap-3 bg-nav-bg px-4 py-2 text-nav-text-active">
          <Icon name="chat" size="xl" />
          <h2 id="assistant-title" className="flex-1 text-base font-semibold">
            {t('title')}
          </h2>
          <IconButton autoFocus label={t('close')} icon="minus" onClick={onClose} tone="inverse" />
        </header>
        <div className="flex min-h-16 flex-1 flex-col gap-3 overflow-y-auto bg-bg-surface-alt p-4">
          <p className="text-xs font-semibold text-text-secondary">{t('example')}</p>
          <ChatBubble outgoing speaker={t('me')} text={t('question')} />
          <ChatBubble speaker={t('title')} text={t('answer')} />
        </div>
        <footer className="shrink-0 border-t border-border-default p-3">
          <div className="flex items-end gap-2">
            <textarea
              aria-label={t('input')}
              aria-describedby="assistant-preview"
              placeholder={t('placeholder')}
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="min-w-0 flex-1 resize-none rounded-lg border border-border-strong bg-bg-surface px-3 py-2 text-base text-text-primary focus-visible:outline-2 focus-visible:outline-border-focus"
            />
            <IconButton icon="send" label={t('send')} disabled />
          </div>
          <p id="assistant-preview" className="mt-2 text-xs text-text-secondary">
            {t('preview')}
          </p>
        </footer>
      </section>
    </aside>
  )
  return anchor ? createPortal(panel, anchor) : panel
}
