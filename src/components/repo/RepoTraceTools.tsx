import { GitBranch, Zap, Database, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { RepoTraceMode } from '@/types/repo'

const TRACES: { id: RepoTraceMode; label: string; icon: typeof GitBranch }[] = [
  { id: 'related', label: 'Related files', icon: Link2 },
  { id: 'imports', label: 'Import trace', icon: GitBranch },
  { id: 'event', label: 'Event flow', icon: Zap },
  { id: 'state', label: 'State flow', icon: Database },
]

interface RepoTraceToolsProps {
  value: RepoTraceMode
  onChange: (mode: RepoTraceMode) => void
  disabled?: boolean
  compact?: boolean
}

export function RepoTraceTools({ value, onChange, disabled, compact }: RepoTraceToolsProps) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', compact && 'gap-1')}>
      {TRACES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          disabled={disabled}
          onClick={() => onChange(id)}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
            value === id
              ? 'border-bl-accent bg-bl-accent/20 text-bl-accent-hover'
              : 'border-bl-border text-bl-muted hover:text-bl-text hover:bg-bl-surface-2',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          <Icon className="h-3 w-3" />
          {label}
        </button>
      ))}
    </div>
  )
}
