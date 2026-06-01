import { memo, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import type { AwarenessAction, AwarenessChipTone } from '@/lib/workspace/agent-awareness'
import { AgentPresenceBadge } from '@/components/agent/awareness/AgentPresenceBadge'

const TONE_CLASS: Record<AwarenessChipTone, string> = {
  neutral: 'border-bl-border/35 text-bl-muted bg-[#0c0d12]/80',
  success: 'border-emerald-500/25 text-emerald-300/90 bg-emerald-500/5',
  warning: 'border-amber-500/25 text-amber-200/90 bg-amber-500/8',
  accent: 'border-violet-500/30 text-violet-200/90 bg-violet-500/8',
  error: 'border-red-500/25 text-red-300/90 bg-red-500/8',
}

interface AgentAwarenessStripProps {
  onSuggestion?: (action: AwarenessAction) => void
  className?: string
}

export const AgentAwarenessStrip = memo(function AgentAwarenessStrip({
  onSuggestion,
  className,
}: AgentAwarenessStripProps) {
  const chips = useAwarenessStore((s) => s.snapshot.chips)
  const suggestions = useAwarenessStore((s) => s.snapshot.suggestions)
  const terminalLabel = useAwarenessStore((s) => s.snapshot.terminalLabel)
  const terminalTone = useAwarenessStore((s) => s.snapshot.terminalTone)

  const handleSuggestion = useCallback(
    (action: AwarenessAction) => {
      onSuggestion?.(action)
    },
    [onSuggestion]
  )

  if (chips.length === 0 && suggestions.length === 0) return null

  return (
    <div
      className={cn(
        'shrink-0 flex flex-col gap-1 px-2 py-1 border-b border-bl-border/20 bg-[#07080c]/95',
        className
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AgentPresenceBadge compact />
        <span
          className={cn(
            'hidden sm:inline text-[10px] px-1.5 py-0.5 rounded border shrink-0',
            TONE_CLASS[terminalTone]
          )}
          title="Build / terminal"
        >
          {terminalLabel}
        </span>
        <div className="flex-1 min-w-0 overflow-x-auto ide-tab-strip flex items-center gap-1 py-0.5">
          {chips.map((chip) => (
            <span
              key={chip.id}
              className={cn(
                'awareness-chip shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors',
                TONE_CLASS[chip.tone]
              )}
            >
              {chip.label}
            </span>
          ))}
        </div>
      </div>

      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pl-0.5">
          <span className="text-[9px] text-bl-muted/60 uppercase tracking-wide mr-0.5">Suggest</span>
          {suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSuggestion(s.action)}
              className="awareness-suggestion text-[10px] px-2 py-0.5 rounded-full border border-violet-500/20 text-violet-200/90 hover:bg-violet-500/10 hover:border-violet-500/35 transition-colors"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
})
