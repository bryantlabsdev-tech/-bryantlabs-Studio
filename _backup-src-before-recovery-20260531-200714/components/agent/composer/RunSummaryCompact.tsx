import { memo, useState } from 'react'
import { ChevronDown, ChevronRight, Maximize2 } from 'lucide-react'
import type { AgentRunSummary, RunOverallStatus } from '@/types/agent-run'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'

const STATUS_STYLE: Record<
  RunOverallStatus,
  { label: string; className: string }
> = {
  success: {
    label: 'Success',
    className: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200',
  },
  failed: {
    label: 'Failed',
    className: 'bg-red-500/15 border-red-400/30 text-red-200',
  },
  needs_user_help: {
    label: 'Needs help',
    className: 'bg-amber-500/15 border-amber-400/30 text-amber-200',
  },
  still_running: {
    label: 'Running',
    className: 'bg-violet-500/15 border-violet-400/30 text-violet-200',
  },
  needs_ui_fix: {
    label: 'Needs UI Fix',
    className: 'bg-orange-500/15 border-orange-400/30 text-orange-200',
  },
}

export const RunSummaryCompact = memo(function RunSummaryCompact({
  summary,
  onExpandSummary,
}: {
  summary: AgentRunSummary
  /** Opens the Run Summary popup only (not Live Run). */
  onExpandSummary?: () => void
}) {
  const [open, setOpen] = useState(false)
  const status = STATUS_STYLE[summary.overallStatus]

  return (
    <div className="shrink-0 border-b border-bl-border/20 bg-[#0c0d14]/90">
      <div className="flex items-center gap-1 px-1 py-0.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex-1 flex items-center gap-2 px-1 py-1 text-left hover:bg-white/[0.02] rounded min-w-0"
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-bl-muted shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-bl-muted shrink-0" />
          )}
          <span className="text-[10px] font-semibold text-bl-text/95">Run Summary</span>
          <span
            className={cn(
              'text-[9px] px-1.5 py-0 rounded border font-medium shrink-0',
              status.className
            )}
          >
            {status.label}
          </span>
          <span className="ml-auto text-[9px] text-bl-muted truncate min-w-0">
            {summary.headline}
          </span>
        </button>
        {onExpandSummary && (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onExpandSummary()
            }}
            className="!px-1.5 !py-0.5 !text-[10px] gap-0.5 shrink-0"
            title="Open Run Summary in a separate resizable popup"
          >
            <Maximize2 className="h-3 w-3" />
            Expand Summary
          </Button>
        )}
      </div>
      {open && (
        <div className="px-2 pb-2 text-[10px] space-y-1 border-t border-bl-border/10">
          <p className="text-bl-muted">
            Next: <span className="text-bl-text">{summary.nextRecommendedAction}</span>
          </p>
          <p className="text-bl-muted">
            Files:{' '}
            <span className="text-bl-text tabular-nums">
              {summary.filesCreated.length} created · {summary.filesModified.length} modified
              {summary.filesWithErrors.length > 0
                ? ` · ${summary.filesWithErrors.length} w/ errors`
                : ''}
            </span>
          </p>
          <p className="text-bl-muted">
            Build:{' '}
            <span
              className={cn(
                summary.buildStatus.label === 'passed'
                  ? 'text-emerald-300'
                  : summary.buildStatus.label === 'failed'
                    ? 'text-red-300'
                    : 'text-amber-200'
              )}
            >
              {summary.buildStatus.label}
              {summary.buildStatus.finalCommand
                ? ` (${summary.buildStatus.finalCommand})`
                : ''}
            </span>
          </p>
        </div>
      )}
    </div>
  )
})
