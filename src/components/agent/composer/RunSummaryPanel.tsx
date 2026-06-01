import { memo } from 'react'
import { Maximize2 } from 'lucide-react'
import type { AgentRunSummary } from '@/types/agent-run'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-bl-muted">{title}</p>
      {children}
    </div>
  )
}

function FileList({
  paths,
  empty,
  expanded,
}: {
  paths: string[]
  empty: string
  expanded?: boolean
}) {
  if (!paths.length) {
    return <p className="text-[10px] text-bl-muted">{empty}</p>
  }
  return (
    <ul
      className={cn(
        'text-[10px] font-mono space-y-0.5',
        expanded ? '' : 'max-h-28 overflow-y-auto'
      )}
    >
      {paths.map((p) => (
        <li key={p} className={cn('text-bl-text', expanded ? 'break-all' : 'truncate')}>
          {p}
        </li>
      ))}
    </ul>
  )
}

const OVERALL_LABEL: Record<AgentRunSummary['overallStatus'], string> = {
  success: 'Success',
  failed: 'Failed',
  needs_ui_fix: 'Needs UI Fix',
  needs_user_help: 'Needs user help',
  still_running: 'Still running',
}

export const RunSummaryPanel = memo(function RunSummaryPanel({
  summary,
  expanded = false,
  onExpand,
}: {
  summary: AgentRunSummary
  /** Screenshot-friendly layout without height caps. */
  expanded?: boolean
  onExpand?: () => void
}) {
  const statusClass =
    summary.overallStatus === 'success'
      ? 'text-emerald-300'
      : summary.overallStatus === 'failed'
        ? 'text-red-300'
        : summary.overallStatus === 'needs_ui_fix'
          ? 'text-orange-300'
          : summary.overallStatus === 'needs_user_help'
            ? 'text-amber-200'
            : 'text-violet-200'

  const textSize = expanded ? 'text-[11px]' : 'text-[10px]'

  return (
    <div
      className={cn(
        'rounded border border-violet-500/25 bg-violet-500/5 space-y-2.5',
        expanded ? 'p-4 border-violet-500/20 bg-[#0c0d14]' : 'p-2'
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className={cn('font-semibold text-violet-200/95', expanded ? 'text-sm' : 'text-[11px]')}>
          Run Summary
        </p>
        <div className="flex items-center gap-1.5 ml-auto">
          <span className={cn('font-medium', textSize, statusClass)}>
            {OVERALL_LABEL[summary.overallStatus]}
          </span>
          {onExpand && !expanded && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={onExpand}
              className="!px-1.5 !py-0.5 !text-[10px] gap-1"
              title="Open Run Summary in a separate resizable popup (not Live Run)"
            >
              <Maximize2 className="h-3 w-3" />
              Expand Summary
            </Button>
          )}
        </div>
      </div>

      <Section title="Target project">
        <div className={cn('grid grid-cols-[auto_1fr] gap-x-3 gap-y-1', textSize)}>
          <span className="text-bl-muted">Path</span>
          <span
            className={cn('font-mono text-bl-text', expanded ? 'break-all' : 'truncate')}
            title={summary.target.projectPath ?? ''}
          >
            {summary.target.projectPath ?? 'Not linked'}
          </span>
          <span className="text-bl-muted">Provider</span>
          <span className="text-bl-text">{summary.target.provider ?? '—'}</span>
          <span className="text-bl-muted">Model</span>
          <span className={cn('font-mono text-bl-text', expanded ? 'break-all' : 'truncate')}>
            {summary.target.model ?? '—'}
          </span>
          <span className="text-bl-muted">Budget</span>
          <span className="text-bl-text">{summary.target.runBudget}</span>
        </div>
      </Section>

      <div
        className={cn(
          expanded ? 'grid grid-cols-3 gap-4' : 'grid grid-cols-1 sm:grid-cols-3 gap-3'
        )}
      >
        <Section title="Files created">
          <FileList paths={summary.filesCreated} empty="None yet" expanded={expanded} />
        </Section>
        <Section title="Files modified">
          <FileList paths={summary.filesModified} empty="None yet" expanded={expanded} />
        </Section>
        <Section title="Files with errors">
          <FileList
            paths={summary.filesWithErrors}
            empty="None"
            expanded={expanded}
          />
        </Section>
      </div>

      <Section title="Commands executed">
        {summary.commandsExecuted.length ? (
          <ul
            className={cn(
              'font-mono space-y-0.5',
              textSize,
              expanded ? '' : 'max-h-24 overflow-y-auto'
            )}
          >
            {summary.commandsExecuted.map((cmd) => (
              <li key={cmd} className={cn('text-bl-text', expanded ? 'break-all' : 'truncate')}>
                {cmd}
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('text-bl-muted', textSize)}>No commands yet</p>
        )}
      </Section>

      <Section title="Build status">
        <p className={textSize}>
          <span
            className={cn(
              'font-medium',
              summary.buildStatus.label === 'passed'
                ? 'text-emerald-300'
                : summary.buildStatus.label === 'failed'
                  ? 'text-red-300'
                  : 'text-amber-200'
            )}
          >
            {summary.buildStatus.label}
          </span>
          {summary.buildStatus.finalCommand && (
            <span className="text-bl-muted font-mono ml-1 break-all">
              — {summary.buildStatus.finalCommand}
            </span>
          )}
        </p>
      </Section>

      <Section title="Errors remaining">
        {summary.errorsRemaining.length ? (
          <ul
            className={cn('space-y-1', textSize, expanded ? '' : 'max-h-32 overflow-y-auto')}
          >
            {summary.errorsRemaining.map((err, i) => (
              <li key={`${err.file ?? ''}-${i}`} className="text-red-200/90">
                {err.file && (
                  <span className="font-mono text-red-100/80 block break-all">
                    {err.file}
                    {err.line != null ? `:${err.line}` : ''}
                    {err.column != null ? `:${err.column}` : ''}
                    {err.tsCode ? ` (${err.tsCode})` : ''}
                  </span>
                )}
                <span>{err.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('text-emerald-300/90', textSize)}>No errors reported</p>
        )}
      </Section>

      <Section title="What BLAI did">
        <ul className={cn('text-bl-text space-y-1 list-disc pl-4', textSize)}>
          {summary.whatBlaiDid.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Section>

      <Section title="Next recommended action">
        <p className={cn('text-violet-100/95 font-medium', textSize)}>
          {summary.nextRecommendedAction}
        </p>
      </Section>
    </div>
  )
})
