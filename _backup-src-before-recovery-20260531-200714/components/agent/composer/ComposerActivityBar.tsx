import { memo } from 'react'
import { cn } from '@/lib/utils'
import type { AgentActivityPhase } from '@/types/tool-loop'
import { activityPhaseLabel } from '@/lib/agent/composer-stream'

const PHASE_STYLE: Record<AgentActivityPhase, string> = {
  idle: 'text-bl-muted border-bl-border/30',
  thinking: 'text-violet-300 border-violet-500/30 bg-violet-500/10',
  editing: 'text-sky-300 border-sky-500/30 bg-sky-500/10',
  running: 'text-amber-200 border-amber-500/30 bg-amber-500/10',
  verifying: 'text-orange-200 border-orange-500/30 bg-orange-500/10',
  preview_ready: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
}

export const ComposerActivityBar = memo(function ComposerActivityBar({
  phase,
  className,
}: {
  phase: AgentActivityPhase
  className?: string
}) {
  if (phase === 'idle') return null
  const label = activityPhaseLabel(phase)
  if (!label) return null

  return (
    <div
      className={cn(
        'shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-[11px] font-medium',
        PHASE_STYLE[phase],
        className
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
      {label}
    </div>
  )
})
