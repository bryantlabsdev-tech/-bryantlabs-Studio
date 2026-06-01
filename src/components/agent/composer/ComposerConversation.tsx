import { useEffect, useRef } from 'react'
import { MarkdownContent } from '@/components/ui/MarkdownContent'
import type { AgentMessage } from '@/types/agent'
import { cn } from '@/lib/utils'

interface ComposerConversationProps {
  messages: AgentMessage[]
  className?: string
}

export function ComposerConversation({ messages, className }: ComposerConversationProps) {
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  return (
    <div className={cn('flex flex-col min-h-0 h-full px-1.5 py-1', className)}>
      <p className="text-[9px] uppercase tracking-wide font-semibold text-bl-muted/80 mb-1 shrink-0">
        Conversation
      </p>
      <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
        {messages.length === 0 ? (
          <p className="text-[10px] text-bl-muted/80 leading-snug">Task history appears here.</p>
        ) : (
          messages.map((m) => (
            <p
              key={m.id}
              className={cn(
                'rounded px-2 py-1 text-[10px] leading-snug',
                m.role === 'user'
                  ? 'bg-violet-500/12 text-bl-text ml-1 border border-violet-500/15'
                  : 'bg-[#0a0b0f] border border-bl-border/30 text-bl-muted'
              )}
            >
              {m.role === 'assistant' ? (
                <MarkdownContent content={m.content.slice(0, 800)} />
              ) : (
                <span className="whitespace-pre-wrap">{m.content}</span>
              )}
            </p>
          ))
        )}
        <div ref={endRef} />
      </div>
    </div>
  )
}
