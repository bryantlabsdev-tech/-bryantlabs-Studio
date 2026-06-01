import { cn } from '@/lib/utils'
import type { OllamaConnectionStatus } from '@/hooks/useOllama'

interface OllamaStatusBadgeProps {
  status: OllamaConnectionStatus
  className?: string
  compact?: boolean
}

export function OllamaStatusBadge({ status, className, compact }: OllamaStatusBadgeProps) {
  const label =
    status === 'checking'
      ? 'Checking…'
      : status === 'connected'
        ? 'Connected'
        : 'Ollama not running'

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
        status === 'connected' &&
          'border-bl-success/40 bg-bl-success/10 text-bl-success',
        status === 'offline' &&
          'border-bl-danger/40 bg-bl-danger/10 text-bl-danger',
        status === 'checking' &&
          'border-bl-border bg-bl-surface-2 text-bl-muted',
        className
      )}
      title={label}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          status === 'connected' && 'bg-bl-success',
          status === 'offline' && 'bg-bl-danger',
          status === 'checking' && 'bg-bl-muted animate-pulse'
        )}
      />
      {!compact && label}
    </span>
  )
}
