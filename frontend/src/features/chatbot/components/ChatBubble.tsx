/** Conversation bubble with a readable speaker label. */
import type { ReactNode } from 'react'

interface ChatBubbleProps {
  speaker: string
  children: ReactNode
  outgoing?: boolean
}

export function ChatBubble({ speaker, children, outgoing }: Readonly<ChatBubbleProps>) {
  return (
    <div className={outgoing ? 'max-w-[86%] self-end' : 'w-full max-w-[94%] self-start'}>
      <p
        className={`mb-1 text-xs font-semibold text-text-secondary ${outgoing ? 'text-right' : ''}`}
      >
        {speaker}
      </p>
      <div
        className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${outgoing ? 'rounded-br-sm bg-action-secondary whitespace-pre-wrap text-text-inverse' : 'rounded-bl-sm border border-border-default bg-bg-surface text-text-primary'}`}
      >
        {children}
      </div>
    </div>
  )
}
