import type { ReactNode } from 'react'
import {
  Play,
  Pause,
  Square,
  Check,
  X,
  RotateCcw,
  Zap,
  Clock,
  FileCode,
  Terminal,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import type { AgentRunStatus, StreamEntry } from '@/types/agent-run'
import { getRunControlState } from '@/lib/agent/run-controls'
import { useComposerStore } from '@/store/useComposerStore'
import { getPendingReviewPatches } from '@/lib/agent/patch-review'

const STATUS_COLORS: Partial<Record<AgentRunStatus, string>> = {
  idle: 'text-bl-muted',
  planning: 'text-bl-accent',
  reading_files: 'text-bl-accent',
  editing: 'text-violet-400',
  applying: 'text-violet-300',
  installing: 'text-amber-300',
  starting_server: 'text-cyan-300',
  running: 'text-amber-400',
  verifying: 'text-cyan-400',
  fixing_errors: 'text-orange-400',
  retrying: 'text-orange-400',
  waiting_user: 'text-yellow-400',
  preview_ready: 'text-green-400',
  completed: 'text-green-400',
  completed_partial: 'text-amber-300',
  verification_failed: 'text-red-300',
  failed: 'text-red-400',
  failed_needs_user: 'text-red-300',
  cancelled: 'text-bl-muted',
  paused: 'text-bl-muted',
}

interface AgentRunsPanelProps {
  projectId: string | null
}

export function AgentRunsPanel({ projectId }: AgentRunsPanelProps) {
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const runs = useAgentRunStore((s) => s.runs)
  const paused = useAgentRunStore((s) => s.paused)
  const pauseRun = useAgentRunStore((s) => s.pauseRun)
  const resumeRun = useAgentRunStore((s) => s.resumeRun)
  const stopRun = useAgentRunStore((s) => s.stopRun)
  const approvePending = useAgentRunStore((s) => s.approvePending)
  const rejectPending = useAgentRunStore((s) => s.rejectPending)
  const rollbackCheckpoint = useAgentRunStore((s) => s.rollbackCheckpoint)
  const providerDiagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)

  const run = activeRun
  const elapsed =
    run && run.startedAt
      ? Math.floor((Date.now() - run.startedAt) / 1000)
      : 0

  const isActive =
    run &&
    !['completed', 'failed', 'cancelled', 'idle'].includes(run.status)
  const pendingPatchCount = run
    ? getPendingReviewPatches(run.patches, rejectedPatchIds, appliedPatchIds).length
    : 0
  const controls = getRunControlState({
    run: run ?? null,
    paused,
    pendingPatchCount,
    diagnostics: providerDiagnostics,
    hasProviderChange:
      !!run &&
      !!providerDiagnostics &&
      (providerDiagnostics.provider !== (run.activeProvider ?? run.resolvedProvider) ||
        providerDiagnostics.model !== run.resolvedModel),
  })
  const continueRun = () => {
    if (controls.canonicalState === 'paused') {
      resumeRun()
      return
    }
    approvePending()
  }

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      {run ? (
        <>
          <header className="shrink-0 p-3 border-b border-bl-border/50 space-y-2">
            <div className="flex items-start gap-2">
              <StatusPulse status={run.status} />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-bl-muted">
                  Agent run
                </p>
                <p className="text-xs text-bl-text line-clamp-2">{run.objective}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Pill label={run.status.replace('_', ' ')} className={STATUS_COLORS[run.status]} />
              <Pill icon={<Zap className="h-3 w-3" />} label={`${run.confidence}%`} />
              <Pill icon={<Clock className="h-3 w-3" />} label={`${elapsed}s`} />
              <Pill label={`Try ${run.attemptCount}/${run.maxAttempts}`} />
            </div>

            {controls.showApprove && run.pendingApproval && (
              <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2 space-y-2">
                <p className="text-[11px] text-yellow-200">{run.pendingApproval.message}</p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={approvePending}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] bg-green-600/80 text-white"
                  >
                    <Check className="h-3 w-3" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={rejectPending}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] bg-bl-surface-2 text-bl-text"
                  >
                    <X className="h-3 w-3" /> Reject
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-1">
              {isActive && (
                <>
                  {controls.showContinue && (
                    <ControlBtn icon={Play} label={controls.continueLabel} onClick={continueRun} accent />
                  )}
                  {controls.showPause && (
                    <ControlBtn icon={Pause} label="Pause" onClick={pauseRun} />
                  )}
                  {controls.showStop && (
                    <ControlBtn icon={Square} label="Stop" onClick={stopRun} danger />
                  )}
                </>
              )}
            </div>
          </header>

          <div className="shrink-0 px-3 py-2 grid grid-cols-2 gap-2 text-[10px] border-b border-bl-border/30">
            <Stat icon={FileCode} label="Files" value={String(run.appliedEdits.length)} />
            <Stat icon={Terminal} label="Commands" value={String(run.commandsRun.length)} />
          </div>

          {run.executionPlan.length > 0 && (
            <div className="shrink-0 max-h-24 overflow-y-auto px-3 py-2 border-b border-bl-border/30">
              <p className="text-[10px] uppercase text-bl-muted mb-1">Plan</p>
              <ol className="space-y-0.5">
                {run.executionPlan.map((s) => (
                  <li
                    key={s.id}
                    className={cn(
                      'text-[10px] flex gap-1',
                      s.status === 'done' && 'text-green-400/80',
                      s.status === 'running' && 'text-bl-accent',
                      s.status === 'failed' && 'text-red-400'
                    )}
                  >
                    <span className="text-bl-muted">{s.order + 1}.</span>
                    <span className="truncate">{s.title}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {run.checkpoints.length > 0 && (
            <div className="shrink-0 px-3 py-2 border-b border-bl-border/30">
              <p className="text-[10px] uppercase text-bl-muted mb-1">Checkpoints</p>
              {run.checkpoints.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  disabled={!projectId}
                  onClick={() => projectId && void rollbackCheckpoint(cp.id, projectId)}
                  className="w-full text-left text-[10px] flex items-center gap-1 py-0.5 text-bl-accent hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  {cp.label} ({cp.fileSnapshots.length} files)
                </button>
              ))}
            </div>
          )}

          {run.completionSummary &&
            (run.status === 'completed' ||
              run.status === 'completed_partial' ||
              run.status === 'verification_failed' ||
              run.status === 'failed' ||
              run.status === 'cancelled') && (
              <div className="shrink-0 px-3 py-2 border-b border-bl-border/30">
                <p className="text-[10px] uppercase text-bl-muted mb-1">Completion summary</p>
                <div className="space-y-1">
                  <p className="text-[10px] text-bl-muted">
                    <span className="text-bl-text/70 font-medium">What changed:</span>{' '}
                    {run.completionSummary.whatChanged.slice(0, 3).join('; ') || '(none)'}
                  </p>
                  <p className="text-[10px] text-bl-muted">
                    <span className="text-bl-text/70 font-medium">Files:</span>{' '}
                    {run.completionSummary.filesChanged.slice(0, 4).map((f) => f.path).join(', ') ||
                      '(none)'}
                  </p>
                  <p className="text-[10px] text-bl-muted">
                    <span className="text-bl-text/70 font-medium">Commit:</span>{' '}
                    <span className="font-mono">{run.completionSummary.commitMessage}</span>
                  </p>
                </div>
              </div>
            )}

          <StreamLog entries={run.streamLog} className="flex-1" />
        </>
      ) : (
        <div className="p-4 text-bl-muted text-xs space-y-2">
          <p>No active agent run.</p>
          <p>Start an <strong>Autonomous task</strong> from the Agent tab to see live steps here.</p>
        </div>
      )}

      {runs.length > 0 && (
        <footer className="shrink-0 border-t border-bl-border/50 p-2 max-h-28 overflow-y-auto">
          <p className="text-[10px] uppercase text-bl-muted mb-1">Recent runs</p>
          {runs.slice(0, 5).map((r) => (
            <div key={r.id} className="text-[10px] py-1 flex justify-between gap-2">
              <span className="truncate text-bl-text/80">{r.objective.slice(0, 40)}…</span>
              <span className={STATUS_COLORS[r.status]}>{r.status}</span>
            </div>
          ))}
        </footer>
      )}
    </div>
  )
}

function StreamLog({
  entries,
  className,
}: {
  entries: StreamEntry[]
  className?: string
}) {
  return (
    <div className={cn('overflow-y-auto p-2 space-y-1 font-mono', className)}>
      {entries.length === 0 ? (
        <p className="text-[10px] text-bl-muted">Waiting for agent activity…</p>
      ) : (
        entries.slice(-40).map((e) => (
          <div key={e.id} className="text-[10px] leading-snug flex gap-1.5">
            <span className="text-bl-muted shrink-0 w-14">
              {new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span
              className={cn(
                'shrink-0 uppercase text-[9px] font-bold w-12',
                e.type === 'thought' && 'text-violet-400',
                e.type === 'action' && 'text-bl-accent',
                e.type === 'terminal' && 'text-amber-400',
                e.type === 'edit' && 'text-green-400',
                e.type === 'retry' && 'text-orange-400',
                e.type === 'status' && 'text-bl-muted'
              )}
            >
              {e.type}
            </span>
            <span className="text-bl-text/90 break-words whitespace-pre-wrap">{e.message}</span>
          </div>
        ))
      )}
    </div>
  )
}

function StatusPulse({ status }: { status: AgentRunStatus }) {
  const active = ['planning', 'editing', 'running', 'verifying', 'retrying'].includes(status)
  return (
    <span
      className={cn(
        'mt-0.5 h-2.5 w-2.5 rounded-full shrink-0',
        active && 'bg-bl-accent animate-pulse shadow-[0_0_8px_rgba(99,102,241,0.6)]',
        status === 'completed' && 'bg-green-500',
        status === 'failed' && 'bg-red-500',
        status === 'waiting_user' && 'bg-yellow-500 animate-pulse',
        !active && status !== 'completed' && status !== 'failed' && status !== 'waiting_user' && 'bg-bl-muted'
      )}
    />
  )
}

function Pill({
  label,
  icon,
  className,
}: {
  label: string
  icon?: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-bl-surface-2 text-[10px]',
        className
      )}
    >
      {icon}
      {label}
    </span>
  )
}

function ControlBtn({
  icon: Icon,
  label,
  onClick,
  accent,
  danger,
}: {
  icon: typeof Play
  label: string
  onClick: () => void
  accent?: boolean
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[10px] font-medium transition-colors',
        accent && 'bg-bl-accent text-white',
        danger && 'bg-red-500/20 text-red-300 hover:bg-red-500/30',
        !accent && !danger && 'bg-bl-surface-2 text-bl-text hover:bg-bl-surface'
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </button>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof FileCode
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-1.5 rounded-md bg-bl-bg/80 px-2 py-1">
      <Icon className="h-3 w-3 text-bl-muted" />
      <span className="text-bl-muted">{label}</span>
      <span className="ml-auto font-medium text-bl-text">{value}</span>
    </div>
  )
}
