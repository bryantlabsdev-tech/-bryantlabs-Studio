import type { AgentRun } from '@/types/agent-run'
import type { AgentPatch } from '@/types/agent'
import { useAppStore } from '@/store/useAppStore'
import { useComposerStore } from '@/store/useComposerStore'
import { buildPatchLedgerFromRun } from '@/lib/agent/patch-ledger'
import { hasPendingApproval } from '@/lib/agent/patch-review'
import {
  composerPhaseForRunStatus,
  shouldClearComposerActivityFlags,
} from '@/lib/agent/run-status-sync'
import {
  focusDiagnosticsPanel,
  syncActivityFromRunStatus,
} from '@/lib/agent/composer-stream'
import { isProviderThrottleApprovalStep } from '@/lib/ai/provider-error-ux'

let lastSyncedRunId: string | null = null

export function resetComposerSyncCursor(): void {
  lastSyncedRunId = null
}

/**
 * Minimal autonomous sync — tool cards drive the live stream; no duplicate timeline/reasoning.
 */
export function syncComposerFromRun(run: AgentRun | null, patches: AgentPatch[]) {
  if (!run) return

  const activeProjectId = useAppStore.getState().activeProjectId
  if (activeProjectId && run.projectId !== activeProjectId) return

  const store = useComposerStore.getState()

  if (store.runSource === 'manual' && store.phase === 'review') {
    return
  }

  if (run.id !== lastSyncedRunId) {
    lastSyncedRunId = run.id
  }

  store.setRunSource('autonomous')
  store.touchActivity()

  syncActivityFromRunStatus(run.status)

  store.setPhase(composerPhaseForRunStatus(run.status))

  if (shouldClearComposerActivityFlags(run.status)) {
    store.setPendingPatchGeneration(false)
    store.setPendingVerification(false)
    store.setIsStreaming(false)
  } else if (run.status === 'editing' || run.status === 'planning') {
    store.setPendingPatchGeneration(true)
    store.setIsStreaming(true)
  } else if (run.status === 'verifying' || run.status === 'running') {
    store.setPendingVerification(true)
  }

  const ledger = buildPatchLedgerFromRun(
    run,
    patches.length ? patches : run.patches,
    store.appliedPatchIds,
    store.rejectedPatchIds
  )

  if (run.status === 'completed' || run.status === 'preview_ready') {
    store.setAgentActivityPhase('preview_ready')
    store.completeComposerRun(
      run.status === 'completed' ? 'Run completed' : 'Preview updated'
    )
    if (ledger.pending.length) {
      store.beginPatchReview(ledger.pending.map((p) => p.id))
    }
  } else if (run.status === 'completed_partial') {
    store.setAgentActivityPhase('idle')
    store.completeComposerRun('Partial completion — some requirements were not met')
    store.dismissPatchReview('done')
  } else if (run.status === 'verification_failed') {
    store.setAgentActivityPhase('idle')
    store.failComposerRun(run.error ?? 'Task verification failed')
    store.dismissPatchReview('done')
  } else if (run.status === 'waiting_user') {
    const providerThrottle = isProviderThrottleApprovalStep(run.pendingApproval?.stepId)
    store.setAgentActivityPhase(providerThrottle ? 'thinking' : 'idle')
    store.setPendingPatchGeneration(false)
    store.setPendingVerification(false)
    store.setIsStreaming(false)
    if (providerThrottle) {
      store.setPhase('running')
      store.touchActivity()
    }
    const waitingOnPatches = hasPendingApproval({
      activeRun: run,
      patches: ledger.all,
      rejectedIds: store.rejectedPatchIds,
      appliedIds: store.appliedPatchIds,
    })
    if (waitingOnPatches && ledger.pending.length > 0) {
      store.setPhase('review')
      store.beginPatchReview(ledger.pending.map((p) => p.id))
    } else if (ledger.pending.length === 0) {
      store.dismissPatchReview('done')
    }
    store.touchActivity()
  } else if (run.status === 'failed_needs_user' || run.status === 'failed') {
    store.setAgentActivityPhase('idle')
    store.setPendingPatchGeneration(false)
    store.setPendingVerification(false)
    store.setIsStreaming(false)
    store.dismissPatchReview('done')
    store.failComposerRun(run.error ?? 'Agent needs your help')
    const errors = run.lastDiagnostics.filter((d) => d.severity === 'error')
    if (errors.length) {
      store.setVerificationIssues(errors.slice(0, 8))
      focusDiagnosticsPanel()
    }
  } else if (run.status === 'cancelled') {
    store.setAgentActivityPhase('idle')
    store.dismissPatchReview('done')
  }

  for (const p of ledger.all) {
    if (!store.revealedPatchIds.includes(p.id)) {
      store.revealPatch(p.id)
    }
    store.upsertFileActivity({
      path: p.path,
      fileName: p.path.split('/').pop() ?? p.path,
      reason: p.summary,
      status: 'modified',
    })
  }

  if (
    run.lastDiagnostics.some((d) => d.severity === 'error') &&
    (run.status === 'fixing_errors' || run.status === 'failed_needs_user' || run.status === 'retrying')
  ) {
    const errors = run.lastDiagnostics.filter((d) => d.severity === 'error')
    store.setVerificationIssues(errors.slice(0, 8))
  }
}
