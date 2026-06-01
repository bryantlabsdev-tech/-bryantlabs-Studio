import { ASSISTANT_MODES } from '@/lib/modes'
import type { AssistantMode } from '@/types'
import { cn } from '@/lib/utils'

interface ModeSelectorProps {
  value: AssistantMode
  onChange: (mode: AssistantMode) => void
}

export function ModeSelector({ value, onChange }: ModeSelectorProps) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
      {ASSISTANT_MODES.map((mode) => (
        <button
          key={mode.id}
          type="button"
          onClick={() => onChange(mode.id)}
          title={mode.description}
          className={cn(
            'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors',
            value === mode.id
              ? 'bg-bl-accent/20 border-bl-accent text-bl-accent-hover'
              : 'border-bl-border text-bl-muted hover:border-bl-muted hover:text-bl-text'
          )}
        >
          {mode.label}
        </button>
      ))}
    </div>
  )
}
