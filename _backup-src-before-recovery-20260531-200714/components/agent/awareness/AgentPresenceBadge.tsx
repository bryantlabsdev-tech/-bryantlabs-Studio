import { memo } from 'react'
import { cn } from '@/lib/utils'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import type { AgentPresence } from '@/lib/workspace/agent-awareness'

const PRESENCE_CLASS: Record<AgentPresence, string> = {
  idle: 'bg-bl-muted/40 agent-presence-idle',
  reading: 'bg-violet-400/80 agent-presence-active',
  editing: 'bg-violet-400 agent-presence-active',
  verifying: 'bg-amber-400/90 agent-presence-active',
  reviewing: 'bg-emerald-400/80 agent-presence-active',
  waiting: 'bg-violet-300/60 agent-presence-pulse',
}

export const AgentPresenceBadge = memo(function AgentPresenceBadge({
  compact,
  className,
}: {
  compact?: boolean
  className?: string
}) {
  const presence = useAwarenessStore((s) => s.snapshot.presence)
  const label = useAwarenessStore((s) => s.snapshot.presenceLabel)
  const working = presence !== 'idle'

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 shrink-0',
        compact ? 'text-[10px]' : 'text-[11px]',
        className
      )}
      title={`Agent: ${label}`}
    >
      <span
        className={cn(
          'h-2 w-2 rounded-full shrink-0 ring-2 ring-[#08090d]',
          PRESENCE_CLASS[presence]
        )}
      />
      <span className={cn('font-medium', working ? 'text-violet-200/90' : 'text-bl-muted')}>
        {label}
      </span>
    </div>
  )
})
