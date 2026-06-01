import { Circle, Pause, Square, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import type { AgentRunStatus } from '@/types/agent-run'
import { Button } from '@/components/ui/Button'
import { getLastStreamAction } from '@/lib/agent/run-context'
import { getRunControlState } from '@/lib/agent/run-controls'
import { getPendingReviewPatches } from '@/lib/agent/patch-review'
import { useComposerStore } from '@/store/useComposerStore'

const STATUS_LABEL: Record<string, string> = {
  planning: 'Planning',
  reading_files: 'Reading files',
  editing: 'Editing',
  applying: 'Applying',
  installing: 'Installing',
  starting_server: 'Starting dev server',
  running: 'Running commands',
  verifying: 'Verifying',
  fixing_errors: 'Fixing errors',
  retrying: 'Retrying',
  waiting_user: 'Waiting',
  paused: 'Paused',
  preview_ready: 'Preview ready',
  completed: 'Done',
  completed_partial: 'Partial',
  verification_failed: 'Verification failed',
  failed: 'Failed',
  failed_needs_user: 'Needs your help',
  cancelled: 'Cancelled',
}

function statusColor(status: AgentRunStatus): string {
  if (status === 'completed' || status === 'preview_ready') return 'text-emerald-400'
  if (status === 'completed_partial') return 'text-amber-300'
  if (status === 'verification_failed') return 'text-red-300'
  if (status === 'failed' || status === 'failed_needs_user') return 'text-red-300'
  if (status === 'waiting_user') return 'text-amber-300'
  if (status === 'cancelled') return 'text-bl-muted'
  return 'text-violet-300'
}

export function AgentRunPanel() {
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const paused = useAgentRunStore((s) => s.paused)
  const pauseRun = useAgentRunStore((s) => s.pauseRun)
  const resumeRun = useAgentRunStore((s) => s.resumeRun)
  const stopRun = useAgentRunStore((s) => s.stopRun)
  const approvePending = useAgentRunStore((s) => s.approvePending)
  const rejectPending = useAgentRunStore((s) => s.rejectPending)
  const providerDiagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)
  if (!activeRun || activeRun.status === 'idle') return null

  const stepLabel = STATUS_LABEL[activeRun.status] ?? activeRun.status
  const editingPaths = [
    ...new Set([
      ...activeRun.patches.map((p) => p.path),
      ...activeRun.appliedEdits,
    ]),
  ].slice(-6)
  const lastCmd = activeRun.commandsRun[activeRun.commandsRun.length - 1]
  const retryCount = activeRun.retryHistory.length
  const lastError =
    activeRun.error ??
    (activeRun.lastDiagnostics.find((d) => d.severity === 'error')?.message ??
      activeRun.retryHistory[activeRun.retryHistory.length - 1]?.reason)
  const why = getLastStreamAction(activeRun)
  const recent = activeRun.streamLog
    .filter((e) => e.type !== 'thought')
    .slice(-5)
  const pendingPatchCount = getPendingReviewPatches(
    activeRun.patches,
    rejectedPatchIds,
    appliedPatchIds
  ).length
  const controls = getRunControlState({
    run: activeRun,
    paused,
    pendingPatchCount,
    diagnostics: providerDiagnostics,
    hasProviderChange:
      !!providerDiagnostics &&
      (providerDiagnostics.provider !==
        (activeRun.activeProvider ?? activeRun.resolvedProvider) ||
        providerDiagnostics.model !== activeRun.resolvedModel),
  })
  const continueRun = () => {
    if (controls.canonicalState === 'paused') {
      resumeRun()
      return
    }
    approvePending()
  }

  return (
    <div className="shrink-0 rounded-lg border border-violet-500/25 bg-violet-500/5 p-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-[11px] font-medium', statusColor(activeRun.status))}>
          <Circle className="h-2 w-2 fill-current animate-pulse" />
          {stepLabel}
        </span>
        <span className="text-[10px] text-bl-muted tabular-nums">
          {activeRun.attemptCount}/{activeRun.maxAttempts}
          {retryCount > 0 ? ` · ${retryCount} retr${retryCount === 1 ? 'y' : 'ies'}` : ''}
        </span>
        <span className="text-[10px] text-bl-muted tabular-nums">
          {activeRun.confidence}% conf
        </span>
        <div className="flex gap-1 ml-auto">
          {controls.showContinue && (
            <>
              <Button type="button" size="sm" variant="primary" className="!py-0.5 !px-2 !text-[10px]" onClick={continueRun}>
                <Check className="h-3 w-3" />
                {controls.continueLabel}
              </Button>
              {controls.showStop && (
                <Button type="button" size="sm" variant="ghost" className="!py-0.5 !px-2 !text-[10px]" onClick={rejectPending}>
                <X className="h-3 w-3" />
                  {controls.stopLabel}
                </Button>
              )}
            </>
          )}
          {controls.showPause && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="!py-0.5 !px-2 !text-[10px]"
                  onClick={paused ? resumeRun : pauseRun}
                >
                  <Pause className="h-3 w-3" />
                </Button>
                {controls.showStop && (
                  <Button type="button" size="sm" variant="ghost" className="!py-0.5 !px-2 !text-[10px]" onClick={stopRun}>
                  <Square className="h-3 w-3" />
                  </Button>
                )}
              </>
            )}
        </div>
      </div>

      {(activeRun.pendingApproval?.message ?? activeRun.error) && (
        <p className="text-[10px] text-amber-200/90 border border-amber-500/20 rounded px-2 py-1 bg-amber-500/5">
          {activeRun.pendingApproval?.message ?? activeRun.error}
        </p>
      )}

      {why && (
        <p className="text-[10px] text-bl-muted/90 truncate" title={why}>
          <span className="text-violet-400/70">Why:</span> {why}
        </p>
      )}

      {editingPaths.length > 0 && (
        <p className="text-[10px] text-bl-muted font-mono truncate" title={editingPaths.join(', ')}>
          Files: {editingPaths.join(', ')}
        </p>
      )}

      {lastCmd && (
        <p className="text-[10px] text-bl-muted font-mono truncate" title={lastCmd}>
          Command: {lastCmd}
        </p>
      )}

      {lastError && activeRun.status !== 'completed' && (
        <p className="text-[10px] text-red-300/90 truncate border border-red-500/15 rounded px-2 py-0.5 bg-red-500/5" title={lastError}>
          {lastError}
        </p>
      )}

      {recent.length > 0 && (
        <ul className="max-h-16 overflow-y-auto space-y-0.5 text-[10px] font-mono text-bl-muted/80">
          {recent.map((e) => (
            <li key={e.id} className="truncate">
              <span className="text-violet-400/60">{e.type}</span> {e.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
