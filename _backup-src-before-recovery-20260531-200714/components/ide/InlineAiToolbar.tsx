import { memo } from 'react'
import {
  Sparkles,
  MessageSquare,
  Wand2,
  Zap,
  Bug,
  FileText,
  FlaskConical,
  Pencil,
} from 'lucide-react'
import type { InlineAiMode } from '@/lib/agent/inline-selection-edit'
import { INLINE_AI_MODE_LABELS } from '@/lib/agent/inline-selection-edit'
import { cn } from '@/lib/utils'

const TOOLBAR_ACTIONS: {
  mode: InlineAiMode
  icon: typeof Sparkles
  short: string
}[] = [
  { mode: 'edit', icon: Pencil, short: 'Edit' },
  { mode: 'explain', icon: MessageSquare, short: 'Explain' },
  { mode: 'refactor', icon: Wand2, short: 'Refactor' },
  { mode: 'optimize', icon: Zap, short: 'Optimize' },
  { mode: 'fix', icon: Bug, short: 'Fix' },
  { mode: 'docs', icon: FileText, short: 'Docs' },
  { mode: 'tests', icon: FlaskConical, short: 'Tests' },
]

interface InlineAiToolbarProps {
  anchor: { top: number; left: number }
  onAction: (mode: InlineAiMode) => void
}

export const InlineAiToolbar = memo(function InlineAiToolbar({
  anchor,
  onAction,
}: InlineAiToolbarProps) {
  return (
    <div
      className={cn(
        'fixed z-[85] flex items-center gap-0.5 p-1 rounded-lg',
        'border border-bl-border/70 bg-bl-surface/92 backdrop-blur-xl',
        'shadow-lg shadow-indigo-950/35',
        'animate-in fade-in slide-in-from-top-1 duration-150'
      )}
      style={{ top: anchor.top, left: anchor.left }}
      role="toolbar"
      aria-label="Inline AI"
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="flex items-center gap-1 px-1.5 text-[10px] text-bl-accent border-r border-bl-border/50 mr-0.5">
        <Sparkles className="h-3 w-3" />
        AI
      </span>
      {TOOLBAR_ACTIONS.map(({ mode, icon: Icon, short }) => (
        <button
          key={mode}
          type="button"
          title={INLINE_AI_MODE_LABELS[mode]}
          onClick={() => onAction(mode)}
          className={cn(
            'flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium',
            'text-bl-muted hover:text-bl-accent hover:bg-bl-accent/15 transition-colors'
          )}
        >
          <Icon className="h-3 w-3" />
          <span className="hidden sm:inline">{short}</span>
        </button>
      ))}
      <kbd className="ml-1 px-1 text-[9px] text-bl-muted font-mono border border-bl-border/50 rounded">
        ⌘I
      </kbd>
    </div>
  )
})
