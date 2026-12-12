/** Conversation bubble with a readable speaker label. */
interface ChatBubbleProps {
  speaker: string
  text: string
  outgoing?: boolean
}

export function ChatBubble({ speaker, text, outgoing }: ChatBubbleProps) {
  return (
    <div className={outgoing ? 'max-w-[86%] self-end' : 'max-w-[90%] self-start'}>
      <p
        className={`mb-1 text-xs font-semibold text-text-secondary ${outgoing ? 'text-right' : ''}`}
      >
        {speaker}
      </p>
      <p
        className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${outgoing ? 'rounded-br-sm bg-action-secondary text-text-inverse' : 'rounded-bl-sm border border-border-default bg-bg-surface text-text-primary'}`}
      >
        {text}
      </p>
    </div>
  )
}
