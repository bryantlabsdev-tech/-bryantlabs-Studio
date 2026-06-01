import { memo, useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FileText,
  FolderOpen,
  Pencil,
  Search,
  Terminal,
  GitBranch,
  TestTube2,
  Sparkles,
  AlertCircle,
  Stethoscope,
  Loader2,
  RotateCcw,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ComposerToolStep, ToolStepStatus } from '@/types/tool-loop'
import { getRetryStrategyLabel } from '@/lib/agent/jsx-edit-strategy'
import type { AgentToolName } from '@/types/tool-loop'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { RunCompletionSummaryCard } from '@/components/agent/composer/RunCompletionSummaryCard'

const TOOL_ICON: Record<AgentToolName, typeof FileText> = {
  read_file: FileText,
  list_dir: FolderOpen,
  grep: Search,
  codebase_search: Sparkles,
  edit_file: Pencil,
  run_terminal: Terminal,
  run_tests: TestTube2,
  git_status: GitBranch,
  git_diff: GitBranch,
  read_diagnostics: Stethoscope,
  done: CheckCircle2,
}

const TOOL_BADGE: Record<AgentToolName, string> = {
  read_file: 'read_file',
  list_dir: 'list_dir',
  grep: 'grep',
  codebase_search: 'codebase_search',
  edit_file: 'edit_file',
  run_terminal: 'run_terminal',
  run_tests: 'run_tests',
  git_status: 'git_status',
  git_diff: 'git_diff',
  read_diagnostics: 'diagnostics',
  done: 'done',
}

function StepIcon({ status }: { status: ToolStepStatus }) {
  if (status === 'pending') {
    return <Circle className="h-2.5 w-2.5 text-bl-muted/60 shrink-0" />
  }
  if (status === 'running' || status === 'retrying') {
    return (
      <Loader2
        className={cn(
          'h-3 w-3 shrink-0 animate-spin',
          status === 'retrying' ? 'text-amber-400' : 'text-violet-400'
        )}
      />
    )
  }
  if (status === 'failed') {
    return <AlertCircle className="h-2.5 w-2.5 text-red-400 shrink-0" />
  }
  return <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400/90 shrink-0" />
}

function ToolCard({
  step,
  showRetryDebug,
}: {
  step: ComposerToolStep
  showRetryDebug?: boolean
}) {
  const defaultOpen =
    step.stepKind === 'validation' ||
    step.stepKind === 'completion_summary' ||
    step.status === 'running' ||
    step.status === 'retrying' ||
    step.tool === 'run_terminal' ||
    step.status === 'failed'
  const [open, setOpen] = useState(defaultOpen)
  const bodyRef = useRef<HTMLPreElement>(null)
  const Icon = TOOL_ICON[step.tool] ?? FileText
  const isValidation = step.stepKind === 'validation'
  const isParseError = step.stepKind === 'parse_error'
  const isFullRewrite = step.stepKind === 'full_rewrite'
  const isRollback = step.stepKind === 'rollback'
  const isDecision = step.stepKind === 'decision'
  const hasExpand = !!(
    step.body ||
    step.filePath ||
    step.command ||
    step.patchSummary ||
    (step.liveOutput && step.liveOutput.length)
  )
  const expanded = open && hasExpand
  const isLive = step.status === 'running' || step.status === 'retrying' || step.status === 'pending'

  useEffect(() => {
    if (isLive && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [step.body, step.liveOutput?.length, isLive])

  return (
    <li
      className={cn(
        'stream-tool-card rounded border overflow-hidden transition-shadow duration-150',
        isValidation && 'border-amber-500/35 bg-amber-500/[0.06]',
        isParseError && 'border-red-500/35 bg-red-500/[0.06]',
        step.stepKind === 'full_rewrite' && 'border-violet-500/35 bg-violet-500/[0.06]',
        isRollback && 'border-orange-500/35 bg-orange-500/[0.06]',
        isDecision && 'border-bl-border/20 bg-white/[0.02]',
        !isValidation &&
          !isParseError &&
          step.stepKind !== 'full_rewrite' &&
          !isRollback &&
          !isDecision &&
          'border-bl-border/25 bg-[#0a0b0f]/90',
        step.status === 'running' && 'ring-1 ring-violet-500/30 shadow-[0_0_12px_rgba(139,92,246,0.12)]'
      )}
    >
      <button
        type="button"
        className="w-full flex items-start gap-1.5 px-1.5 py-1 text-left hover:bg-white/[0.02]"
        onClick={() => hasExpand && setOpen((v) => !v)}
        disabled={!hasExpand}
      >
        <span className="mt-1 shrink-0">
          <StepIcon status={step.status} />
        </span>
        {!isDecision && (
          <Icon className="h-3.5 w-3.5 text-bl-muted shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isValidation ? (
              <span className="text-[9px] font-mono uppercase tracking-wide text-amber-400/90 px-1 py-0 rounded bg-amber-500/15">
                validation
              </span>
            ) : isRollback ? (
              <span className="text-[9px] font-mono uppercase tracking-wide text-orange-300 px-1 py-0 rounded bg-orange-500/15">
                rollback
              </span>
            ) : isFullRewrite ? (
              <span className="text-[9px] font-mono uppercase tracking-wide text-violet-400/90 px-1 py-0 rounded bg-violet-500/15">
                rewrite
              </span>
            ) : isDecision ? (
              <span className="text-[9px] font-mono uppercase tracking-wide text-bl-muted px-1 py-0 rounded bg-white/5">
                decision
              </span>
            ) : (
              !step.isStatus && (
                <span className="text-[9px] font-mono uppercase tracking-wide text-violet-400/80 px-1 py-0 rounded bg-violet-500/10">
                  {TOOL_BADGE[step.tool]}
                </span>
              )
            )}
            {step.editStrategy && (
              <span
                className="text-[8px] font-mono uppercase tracking-wide text-cyan-300/80 px-1 py-0 rounded bg-cyan-500/10"
                title="Execution strategy"
              >
                {step.editStrategy.replace(/_/g, ' ')}
              </span>
            )}
            {step.status === 'retrying' && (
              <RotateCcw className="h-2.5 w-2.5 text-amber-400/80" />
            )}
            {isRollback && <RotateCcw className="h-2.5 w-2.5 text-orange-300/90" />}
            <span
              className={cn(
                'text-[11px] font-medium',
                step.status === 'failed' ? 'text-red-300/90' : 'text-bl-text/95',
                isDecision && 'text-bl-muted italic'
              )}
            >
              {step.summary}
            </span>
          </div>
          {!expanded && step.filePath && (
            <p className="text-[10px] font-mono text-bl-muted truncate mt-0.5">{step.filePath}</p>
          )}
          {step.editPreview && (
            <p className="text-[9px] text-bl-muted/80 mt-0.5 truncate">
              {step.editPreview.region}
              {step.editPreview.confidence != null && (
                <span className="ml-1 text-violet-300/70">
                  · {Math.round(step.editPreview.confidence)}% conf
                </span>
              )}
              {step.editPreview.validationStatus && (
                <span
                  className={cn(
                    'ml-1',
                    step.editPreview.validationStatus === 'passed'
                      ? 'text-emerald-400/80'
                      : step.editPreview.validationStatus === 'failed'
                        ? 'text-red-400/80'
                        : 'text-amber-300/80'
                  )}
                >
                  · {step.editPreview.validationStatus}
                </span>
              )}
            </p>
          )}
          {step.nextHint && !expanded && (
            <p className="text-[9px] text-violet-300/60 mt-0.5 truncate">Next: {step.nextHint}</p>
          )}
        </div>
        {hasExpand && (
          <span className="text-bl-muted shrink-0 mt-0.5">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
        )}
      </button>
      {expanded && (
        <div className="border-t border-bl-border/20 px-2 py-1.5 space-y-1 text-[10px] font-mono text-bl-muted/90">
          {step.stepKind === 'completion_summary' && step.completion ? (
            <div className="font-sans">
              <RunCompletionSummaryCard completion={step.completion} />
            </div>
          ) : (
            <>
              {step.why && (
                <p className="text-[9px] text-bl-muted/70 not-italic font-sans">Why: {step.why}</p>
              )}
              {step.filePath && (
                <p>
                  <span className="text-bl-muted/60">path </span>
                  {step.filePath}
                </p>
              )}
              {step.command && (
                <p>
                  <span className="text-bl-muted/60">$ </span>
                  {step.command}
                </p>
              )}
              {step.patchSummary && (
                <p>
                  <span className="text-bl-muted/60">patch </span>
                  {step.patchSummary}
                </p>
              )}
              {(step.body || step.liveOutput?.length) && (
                <pre
                  ref={bodyRef}
                  className="whitespace-pre-wrap break-all text-[9px] max-h-28 overflow-y-auto bg-black/30 rounded p-1"
                >
                  {step.body ?? step.liveOutput?.join('\n')}
                </pre>
              )}
              {step.nextHint && (
                <p className="text-[9px] text-violet-300/70 not-italic font-sans">
                  → {step.nextHint}
                </p>
              )}
              {showRetryDebug && step.retryDebug && (
                <div className="rounded border border-cyan-500/20 bg-cyan-500/5 p-1.5 text-[8px] space-y-0.5 not-italic font-mono">
                  <p className="text-cyan-300/90 font-sans font-medium">Retry state</p>
                  <p>strategy: {step.retryDebug.current}</p>
                  <p>retries: {step.retryDebug.retryCount}</p>
                  <p>jsx failures: {step.retryDebug.jsxFailures}</p>
                  <p>allowFullRewrite: {String(step.retryDebug.allowFullRewrite)}</p>
                  <p>broadRebuild: {String(step.retryDebug.broadRebuild)}</p>
                  {step.retryDebug.attempted.length > 0 && (
                    <p>attempted: {step.retryDebug.attempted.join(' → ')}</p>
                  )}
                  {step.retryDebug.escalationHistory.length > 0 && (
                    <p className="whitespace-pre-wrap">
                      history:{'\n'}
                      {step.retryDebug.escalationHistory.join('\n')}
                    </p>
                  )}
                </div>
              )}
              {showRetryDebug && step.editStrategy && !step.retryDebug && (
                <p className="text-[8px] text-cyan-300/70">
                  strategy: {step.editStrategy} · {getRetryStrategyLabel(step.editStrategy)}
                </p>
              )}
              {isParseError && (
                <div className="pt-1 not-italic font-sans">
                  <button
                    type="button"
                    onClick={() => useAgentRunStore.getState().stopRun()}
                    className="text-[10px] px-2 py-0.5 rounded border border-red-500/40 text-red-300 hover:bg-red-500/15"
                  >
                    Stop
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </li>
  )
}

export const ComposerToolStream = memo(function ComposerToolStream({
  steps,
  className,
  embedded,
  showRetryDebug,
}: {
  steps: ComposerToolStep[]
  className?: string
  /** Inside ComposerRunStream scroll area */
  embedded?: boolean
  showRetryDebug?: boolean
}) {
  if (!steps.length) return null

  if (embedded) {
    return (
      <ul className={cn('px-1 py-1 space-y-1 max-w-none', className)}>
        {steps.map((step) => (
          <ToolCard key={step.id} step={step} showRetryDebug={showRetryDebug} />
        ))}
      </ul>
    )
  }

  return (
    <div
      className={cn(
        'shrink-0 flex flex-col min-h-0 rounded-md border border-bl-border/30 bg-[#08090d]/90 overflow-hidden max-h-[min(50vh,480px)]',
        className
      )}
    >
      {!className?.includes('border-0') && (
        <div className="px-2.5 py-1.5 border-b border-bl-border/20 flex items-center justify-between">
          <span className="text-[10px] font-medium text-violet-300/90">Agent</span>
          <span className="text-[9px] text-bl-muted tabular-nums">{steps.length} steps</span>
        </div>
      )}
      <ul className="overflow-y-auto p-1.5 space-y-1 flex-1 min-h-0">
        {steps.map((step) => (
          <ToolCard key={step.id} step={step} showRetryDebug={showRetryDebug} />
        ))}
      </ul>
    </div>
  )
})
