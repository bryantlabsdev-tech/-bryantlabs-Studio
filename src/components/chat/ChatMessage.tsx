import { BookmarkPlus, User, Bot } from 'lucide-react'
import { MarkdownContent } from '@/components/ui/MarkdownContent'
import { CopyButton } from '@/components/ui/CopyButton'
import { Button } from '@/components/ui/Button'
import type { ChatMessage as ChatMessageType } from '@/types'
import { cn } from '@/lib/utils'

interface ChatMessageProps {
  message: ChatMessageType
  onSaveToMemory?: (content: string) => void
  saveDisabled?: boolean
}

export function ChatMessageBubble({ message, onSaveToMemory, saveDisabled }: ChatMessageProps) {
  const isUser = message.role === 'user'

  return (
    <div className={cn('flex gap-3', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <div
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
          isUser ? 'bg-bl-surface-2' : 'bg-bl-accent/20'
        )}
      >
        {isUser ? (
          <User className="h-4 w-4 text-bl-muted" />
        ) : (
          <Bot className="h-4 w-4 text-bl-accent-hover" />
        )}
      </div>
      <div className={cn('flex max-w-[85%] flex-col gap-2', isUser ? 'items-end' : 'items-start')}>
        <div
          className={cn(
            'rounded-xl px-4 py-3 text-sm',
            isUser
              ? 'bg-bl-accent text-white'
              : 'bg-bl-surface-2 border border-bl-border'
          )}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap">{message.content}</p>
          ) : (
            <MarkdownContent content={message.content} />
          )}
        </div>
        {!isUser && message.content && (
          <div className="flex flex-wrap gap-2">
            <CopyButton text={message.content} label="Copy" />
            {onSaveToMemory && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSaveToMemory(message.content)}
                disabled={saveDisabled}
                type="button"
              >
                <BookmarkPlus className="h-4 w-4" />
                Save to Memory
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
