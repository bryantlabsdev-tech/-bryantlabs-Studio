import { cn } from '@/lib/utils'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import type { SmartResponseMode } from '@/lib/performance/tier'

const MODES: { id: SmartResponseMode; label: string }[] = [
  { id: 'quick-answer', label: 'Quick' },
  { id: 'fix-error', label: 'Fix Error' },
  { id: 'explain-file', label: 'Explain' },
  { id: 'generate-patch', label: 'Patch' },
  { id: 'refactor-safe', label: 'Refactor' },
  { id: 'deep-analysis', label: 'Deep' },
]

interface SmartResponseModeBarProps {
  onModePick?: (mode: SmartResponseMode) => void
}

export function SmartResponseModeBar({ onModePick }: SmartResponseModeBarProps) {
  const responseMode = usePerformanceStore((s) => s.responseMode)
  const setResponseMode = usePerformanceStore((s) => s.setResponseMode)

  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => {
            setResponseMode(m.id)
            onModePick?.(m.id)
          }}
          className={cn(
            'shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium border transition-colors',
            responseMode === m.id
              ? 'bg-bl-accent/15 border-bl-accent text-bl-accent'
              : 'border-bl-border/60 text-bl-muted hover:border-bl-muted'
          )}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
}
