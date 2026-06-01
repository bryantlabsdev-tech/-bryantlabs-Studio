import { memo, useEffect, useMemo, useRef } from 'react'
import { X, Undo2, Check, FileDiff, ArrowRight } from 'lucide-react'
import type { AgentPatch } from '@/types/agent'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import {
  computePatchReviewStats,
  getPendingReviewPatches,
  getEscalationMessage,
  hasPendingApproval,
  isRunEscalation,
  logReviewApprovalDebug,
  shouldShowEscalationControls,
  shouldShowReviewControls,
} from '@/lib/agent/patch-review'
import {
  confidenceTierClass,
  confidenceTierLabel,
  getConfidenceTier,
} from '@/lib/agent/confidence-tier'
import { summaryPathConfidence } from '@/lib/agent/confidence'
import { useComposerStore } from '@/store/useComposerStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import {
  APPROVAL_MODE_LABELS,
  getAgentApprovalMode,
  runApprovalModeToUi,
} from '@/lib/agent/approval-mode'

export interface ComposerReviewBarProps {
  patches: AgentPatch[]
  projectId: string | undefined
  busy: boolean
  onApplyAll: () => void
  onApplyOne: (patchId: string) => void
  onRejectAll: () => void
  onRejectOne: (patchId: string) => void
  onContinueRun: () => void
  onRejectRun: () => void
  onOpenDiff: (patchId: string) => void
}

export const ComposerReviewBar = memo(function ComposerReviewBar({
  patches,
  projectId,
  busy,
  onApplyAll,
  onApplyOne,
  onRejectAll,
  onRejectOne,
  onContinueRun,
  onRejectRun,
  onOpenDiff,
}: ComposerReviewBarProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const phase = useComposerStore((s) => s.phase)
  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)
  const isApplying = useComposerStore((s) => s.isApplying)
  const composerState = useComposerStore((s) => s)
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const rollbackCheckpoint = useAgentRunStore((s) => s.rollbackCheckpoint)

  const pending = useMemo(
    () => getPendingReviewPatches(patches, rejectedPatchIds, appliedPatchIds),
    [patches, rejectedPatchIds, appliedPatchIds]
  )

  const reviewContext = useMemo(
    () => ({
      activeRun,
      patches,
      rejectedIds: rejectedPatchIds,
      appliedIds: appliedPatchIds,
    }),
    [activeRun, patches, rejectedPatchIds, appliedPatchIds]
  )

  const waitingForApproval = hasPendingApproval(reviewContext)
  const escalationMode = isRunEscalation(reviewContext)

  const visible =
    shouldShowReviewControls({
      composer: composerState,
      patchCount: patches.length,
      externalBusy: busy,
      activeRun,
      pendingPatchCount: pending.length,
      waitingForApproval,
    }) || shouldShowEscalationControls(reviewContext)

  const stats = useMemo(() => computePatchReviewStats(pending), [pending])
  const lastCheckpoint = activeRun?.checkpoints[activeRun.checkpoints.length - 1]
  const actionsEnabled = waitingForApproval && !busy && !isApplying && pending.length > 0
  const canContinueEscalation = escalationMode && !busy && !isApplying
  const canContinueApproval =
    waitingForApproval && !busy && !isApplying && (pending.length === 0 || appliedPatchIds.length > 0)

  const escalationMessage = getEscalationMessage(activeRun, {
    patches,
    rejectedIds: rejectedPatchIds,
    appliedIds: appliedPatchIds,
  })

  useEffect(() => {
    logReviewApprovalDebug('render', {
      visible,
      waitingForApproval,
      escalationMode,
      phase,
      patchCount: patches.length,
      pendingCount: pending.length,
      approvalMode: getAgentApprovalMode(),
      runStatus: activeRun?.status,
      pendingApproval: activeRun?.pendingApproval,
      actionsEnabled,
      busy,
      isApplying,
    })
  }, [
    visible,
    waitingForApproval,
    escalationMode,
    phase,
    patches.length,
    pending.length,
    activeRun?.status,
    activeRun?.pendingApproval,
    actionsEnabled,
    busy,
    isApplying,
  ])

  useEffect(() => {
    if (!visible || !barRef.current) return
    barRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [visible, waitingForApproval, escalationMode, pending.length])

  if (!visible) {
    return null
  }

  const tier = stats.minScore != null ? getConfidenceTier(stats.minScore) : null
  const runMode = activeRun?.approvalMode
    ? runApprovalModeToUi(activeRun.approvalMode)
    : getAgentApprovalMode()
  const modeLabel = APPROVAL_MODE_LABELS[runMode].title
  const approvalMessage =
    escalationMessage ??
    (waitingForApproval ? activeRun?.pendingApproval?.message ?? 'Waiting for you to approve patches…' : null)

  return (
    <div
      ref={barRef}
      className={cn(
        'shrink-0 z-30 border-t',
        waitingForApproval || escalationMode
          ? 'border-amber-500/40 bg-amber-500/[0.08] shadow-[0_-8px_28px_rgba(245,158,11,0.12)]'
          : 'border-violet-500/25 bg-[#0a0b10]/98',
        'backdrop-blur-md px-2.5 py-2 space-y-2'
      )}
    >
      {approvalMessage && (
        <p className="text-[10px] text-amber-100/95 leading-snug border border-amber-500/25 rounded px-2 py-1 bg-amber-500/10">
          {approvalMessage}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 min-h-[32px]">
        <span
          className={cn(
            'text-[9px] px-2 py-0.5 rounded-full font-medium shrink-0 border',
            waitingForApproval
              ? 'bg-amber-500/20 text-amber-100 border-amber-500/35'
              : escalationMode
                ? 'bg-amber-500/20 text-amber-100 border-amber-500/35'
                : 'bg-violet-500/15 text-violet-200 border-violet-500/30'
          )}
          title={APPROVAL_MODE_LABELS[runMode].description}
        >
          {waitingForApproval
            ? 'Approval required'
            : escalationMode
              ? 'Needs your help'
              : 'Review'}{' '}
          · {modeLabel}
        </span>

        {waitingForApproval && pending.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-bl-muted min-w-0 flex-1">
            <span className="tabular-nums">
              <strong className="text-bl-text font-medium">{stats.fileCount}</strong>{' '}
              {stats.fileCount === 1 ? 'file' : 'files'} pending
            </span>
            {stats.averageConfidence != null && tier && (
              <>
                <span className="text-bl-muted/40">·</span>
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded border font-medium tabular-nums',
                    confidenceTierClass(tier)
                  )}
                >
                  {stats.averageConfidence}% · {confidenceTierLabel(tier)}
                </span>
              </>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 ml-auto shrink-0">
          {(waitingForApproval || escalationMode) && (
            <>
              <Button
                size="sm"
                variant="primary"
                type="button"
                disabled={escalationMode ? !canContinueEscalation : !canContinueApproval}
                onClick={onContinueRun}
                className="!bg-amber-600 hover:!bg-amber-500 !text-white"
                title={
                  escalationMode
                    ? 'Continue — send a follow-up or resume planning'
                    : 'Continue autonomous run (Enter)'
                }
              >
                <ArrowRight className="h-3.5 w-3.5" />
                Continue
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                onClick={onRejectRun}
                className="!text-red-300/90 hover:!bg-red-500/10"
                title="Stop run (Esc)"
              >
                <X className="h-3.5 w-3.5" />
                Stop run
              </Button>
            </>
          )}

          {waitingForApproval && lastCheckpoint && projectId && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              disabled={busy || isApplying}
              onClick={() => void rollbackCheckpoint(lastCheckpoint.id, projectId)}
              className="!text-[10px]"
              title="Undo last agent batch"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </Button>
          )}

          {waitingForApproval && (
            <>
              <Button
                size="sm"
                variant="primary"
                type="button"
                disabled={!actionsEnabled}
                onClick={onApplyAll}
                className="!bg-violet-600 hover:!bg-violet-500 !text-white"
                title="Approve all pending patches"
              >
                <Check className="h-3.5 w-3.5" />
                Approve all
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                disabled={!actionsEnabled}
                onClick={onRejectAll}
                className="!text-red-300/90 hover:!bg-red-500/10"
                title="Reject all pending patches"
              >
                <X className="h-3.5 w-3.5" />
                Reject all
              </Button>
            </>
          )}
        </div>
      </div>

      {waitingForApproval && pending.length > 0 && (
        <ul
          className={cn(
            'flex flex-col gap-1 overflow-y-auto',
            pending.length <= 4 ? 'max-h-32' : 'max-h-40'
          )}
        >
          {pending.map((p) => {
            const confidence = summaryPathConfidence(p.confidence)
            const filePath = p.path || '(unknown path)'
            const fileName = filePath.split('/').pop() || '(unknown file)'
            const summaryText = p.summary || 'No summary provided'
            const confidenceLabel = p.confidence?.label ?? 'Unknown'
            return (
              <li
                key={p.id}
                className="flex items-center gap-2 rounded border px-2 py-1 border-amber-500/25 bg-amber-500/[0.04]"
              >
                <span className="text-[10px] font-mono text-bl-text truncate flex-1" title={filePath}>
                  {fileName}
                </span>
                <span className="text-[9px] text-bl-muted tabular-nums shrink-0">
                  {Math.round(confidence.score)}%
                </span>
                <span
                  className="text-[9px] text-bl-muted truncate hidden sm:inline max-w-[120px]"
                  title={confidenceLabel === 'Unknown' ? 'Unknown confidence' : confidenceLabel}
                >
                  {confidenceLabel === 'Unknown' ? 'Unknown confidence' : confidenceLabel}
                </span>
                <span className="text-[9px] text-bl-muted truncate hidden sm:inline max-w-[100px]">
                  {summaryText}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  disabled={busy || isApplying}
                  className="!py-0 !px-1 !text-[9px] shrink-0"
                  onClick={() => onOpenDiff(p.id)}
                  title="Open diff"
                >
                  <FileDiff className="h-3 w-3" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  disabled={busy || isApplying}
                  className="!py-0 !px-1.5 !text-[9px] shrink-0"
                  onClick={() => onApplyOne(p.id)}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  disabled={busy || isApplying}
                  className="!py-0 !px-1.5 !text-[9px] !text-red-300/80 shrink-0"
                  onClick={() => onRejectOne(p.id)}
                >
                  Reject
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      {waitingForApproval && (
        <p className="text-[9px] text-bl-muted/70">
          <span className="text-amber-300/80">Enter</span> continue ·{' '}
          <span className="text-amber-300/80">Esc</span> stop run · Approve applies patches then
          continues
        </p>
      )}
      {escalationMode && !waitingForApproval && (
        <p className="text-[9px] text-bl-muted/70">
          No patches pending — use the prompt below to send a follow-up or try a different approach.
        </p>
      )}
    </div>
  )
})
