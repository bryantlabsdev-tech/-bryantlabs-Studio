import { useCallback, useMemo, useRef } from 'react'
import type { AgentPatch } from '@/types/agent'
import { useComposerStore } from '@/store/useComposerStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { runComposerVerification } from '@/lib/agent/composer-flow'
import {
  getPendingReviewPatches,
  hasPendingApproval,
  isRunEscalation,
  refreshWorkspaceAfterPatchApply,
  clearComposerReviewState,
  logReviewApprovalDebug,
  shouldSkipComposerVerificationForRun,
} from '@/lib/agent/patch-review'
import {
  clearApprovedPatches,
  emitPatchesAppliedToStream,
  getPatchApprovalSnapshot,
} from '@/lib/agent/patch-approval-clear'

export interface PatchReviewActionsDeps {
  projectId: string | undefined
  patches: AgentPatch[]
  onApplyPatches: (patches: AgentPatch[], options?: { skipConfirm?: boolean }) => Promise<void>
  onApplyOne: (patchId: string) => Promise<void>
  onClearSessionPatches: () => Promise<void>
  onAddMessage: (role: 'user' | 'assistant', content: string) => Promise<void>
  setBusy: (busy: boolean) => void
}

export function usePatchReviewActions(deps: PatchReviewActionsDeps) {
  const {
    projectId,
    patches,
    onApplyPatches,
    onApplyOne,
    onClearSessionPatches,
    onAddMessage,
    setBusy,
  } = deps

  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)
  const selectedPatchId = useComposerStore((s) => s.selectedPatchId)
  const isApplying = useComposerStore((s) => s.isApplying)
  const setSelectedPatchId = useComposerStore((s) => s.setSelectedPatchId)
  const rejectPatch = useComposerStore((s) => s.rejectPatch)
  const rejectAllPatches = useComposerStore((s) => s.rejectAllPatches)

  const applyLockRef = useRef(false)
  const lastAppliedBatchRef = useRef<string>('')

  const pendingPatches = useMemo(
    () => getPendingReviewPatches(patches, rejectedPatchIds, appliedPatchIds),
    [patches, rejectedPatchIds, appliedPatchIds]
  )

  const selectedPatch = useMemo(
    () => patches.find((p) => p.id === selectedPatchId) ?? null,
    [patches, selectedPatchId]
  )

  const selectedPending =
    selectedPatch &&
    !rejectedPatchIds.includes(selectedPatch.id) &&
    !appliedPatchIds.includes(selectedPatch.id)

  const finishIfEmpty = useCallback(async () => {
    const stillPending = getPendingReviewPatches(
      patches,
      useComposerStore.getState().rejectedPatchIds,
      useComposerStore.getState().appliedPatchIds
    )
    if (stillPending.length > 0) return
    const ar = useAgentRunStore.getState().activeRun
    if (ar?.sessionId) {
      await clearApprovedPatches({
        sessionId: ar.sessionId,
        runId: ar.id,
        approvedPatchIds: useComposerStore.getState().appliedPatchIds,
      })
    } else {
      await onClearSessionPatches()
      clearComposerReviewState()
    }
  }, [patches, onClearSessionPatches])

  const resumeRunAfterApproval = useCallback(async (approvedIds: string[]) => {
    const ar = useAgentRunStore.getState().activeRun
    if (!ar?.sessionId) return

    await clearApprovedPatches({
      sessionId: ar.sessionId,
      runId: ar.id,
      approvedPatchIds: approvedIds,
      resumePhase: 'verifying',
    })

    emitPatchesAppliedToStream(approvedIds.length)

    if (ar.status === 'waiting_user' && ar.pendingApproval) {
      useAgentRunStore.getState().approvePending()
    }
  }, [])

  const acceptAll = useCallback(async () => {
    const ar = useAgentRunStore.getState().activeRun
    const toApply = getPendingReviewPatches(
      patches,
      useComposerStore.getState().rejectedPatchIds,
      useComposerStore.getState().appliedPatchIds
    )

    const snapshotBefore = getPatchApprovalSnapshot()
    logReviewApprovalDebug('approveAll:before', {
      patchIds: toApply.map((p) => p.id),
      sessionPatchIds: snapshotBefore.sessionPatchIds,
      runPatchIds: snapshotBefore.runPatchIds,
      pendingApprovalStep: snapshotBefore.pendingApprovalStep,
    })

    if (!projectId || applyLockRef.current || isApplying) return

    const batchKey = toApply.map((p) => p.id).sort().join(',')
    if (!toApply.length) {
      if (ar?.sessionId && ar.pendingApproval) {
        await resumeRunAfterApproval(appliedPatchIds)
      }
      return
    }

    if (lastAppliedBatchRef.current === batchKey) {
      logReviewApprovalDebug('approveAll:skip-duplicate-batch', { batchKey })
      await resumeRunAfterApproval(toApply.map((p) => p.id))
      return
    }

    applyLockRef.current = true
    setBusy(true)
    useComposerStore.getState().setApplying(true)
    useComposerStore.getState().setPhase('applying')
    try {
      const paths = toApply.map((p) => p.path)
      await onApplyPatches(toApply, { skipConfirm: true })
      lastAppliedBatchRef.current = batchKey

      if (!shouldSkipComposerVerificationForRun(ar)) {
        const verify = await runComposerVerification(projectId, toApply)
        if (!verify.ok) {
          await onAddMessage('assistant', `Applied, but verification found issues:\n${verify.message}`)
          useComposerStore.getState().markPatchesApplied(toApply.map((p) => p.id))
          useComposerStore.getState().setPhase('review')
          logReviewApprovalDebug('approveAll:verify-failed', {
            ...getPatchApprovalSnapshot(),
          } as Record<string, unknown>)
          return
        }
      }

      await onAddMessage(
        'assistant',
        shouldSkipComposerVerificationForRun(ar)
          ? `Applied ${toApply.length} file(s). Run will continue verification.`
          : `Applied ${toApply.length} file(s).`
      )
      await refreshWorkspaceAfterPatchApply(projectId, paths)
      await resumeRunAfterApproval(toApply.map((p) => p.id))

      const snapshotAfter = getPatchApprovalSnapshot()
      logReviewApprovalDebug('approveAll:after', {
        patchIds: toApply.map((p) => p.id),
        sessionPatchIds: snapshotAfter.sessionPatchIds,
        runPatchIds: snapshotAfter.runPatchIds,
        pendingApprovalStep: snapshotAfter.pendingApprovalStep,
      })
    } finally {
      useComposerStore.getState().setApplying(false)
      setBusy(false)
      applyLockRef.current = false
    }
  }, [
    projectId,
    patches,
    appliedPatchIds,
    isApplying,
    onApplyPatches,
    onAddMessage,
    resumeRunAfterApproval,
    setBusy,
  ])

  const applyOneById = useCallback(
    async (patchId: string) => {
      const patch = patches.find((p) => p.id === patchId)
      if (!projectId || !patch || applyLockRef.current || isApplying) return
      if (rejectedPatchIds.includes(patchId) || appliedPatchIds.includes(patchId)) return

      applyLockRef.current = true
      setBusy(true)
      useComposerStore.getState().setApplying(true)
      try {
        await onApplyOne(patchId)
        useComposerStore.getState().markPatchesApplied([patchId])
        const ar = useAgentRunStore.getState().activeRun
        if (!shouldSkipComposerVerificationForRun(ar)) {
          await runComposerVerification(projectId, [patch])
        }
        await refreshWorkspaceAfterPatchApply(projectId, [patch.path])
        await finishIfEmpty()

        if (ar?.status === 'waiting_user' && ar.pendingApproval) {
          const stillPending = getPendingReviewPatches(
            patches,
            useComposerStore.getState().rejectedPatchIds,
            useComposerStore.getState().appliedPatchIds
          )
          if (stillPending.length === 0) {
            await resumeRunAfterApproval([patchId])
          }
        }
      } finally {
        useComposerStore.getState().setApplying(false)
        setBusy(false)
        applyLockRef.current = false
      }
    },
    [
      projectId,
      patches,
      isApplying,
      rejectedPatchIds,
      appliedPatchIds,
      onApplyOne,
      finishIfEmpty,
      resumeRunAfterApproval,
      setBusy,
    ]
  )

  const applySelected = useCallback(async () => {
    if (!projectId || !selectedPatch || !selectedPending || applyLockRef.current || isApplying) {
      return
    }
    applyLockRef.current = true
    setBusy(true)
    useComposerStore.getState().setApplying(true)
    try {
      await onApplyOne(selectedPatch.id)
      useComposerStore.getState().markPatchesApplied([selectedPatch.id])
      const ar = useAgentRunStore.getState().activeRun
      if (!shouldSkipComposerVerificationForRun(ar)) {
        await runComposerVerification(projectId, [selectedPatch])
      }
      await refreshWorkspaceAfterPatchApply(projectId, [selectedPatch.path])
      await finishIfEmpty()
    } finally {
      useComposerStore.getState().setApplying(false)
      setBusy(false)
      applyLockRef.current = false
    }
  }, [
    projectId,
    selectedPatch,
    selectedPending,
    isApplying,
    onApplyOne,
    finishIfEmpty,
    setBusy,
  ])

  const rejectAll = useCallback(async () => {
    if (!patches.length) return
    const ids = patches.map((p) => p.id)
    rejectAllPatches(ids)
    const ar = useAgentRunStore.getState().activeRun
    if (ar?.sessionId) {
      await clearApprovedPatches({
        sessionId: ar.sessionId,
        runId: ar.id,
        approvedPatchIds: ids,
      })
    } else {
      await onClearSessionPatches()
      clearComposerReviewState()
    }
    if (ar?.status === 'waiting_user' && ar.pendingApproval) {
      useAgentRunStore.getState().rejectPending()
    }
  }, [patches, rejectAllPatches, onClearSessionPatches])

  const continueRun = useCallback(async () => {
    const rejectedIds = useComposerStore.getState().rejectedPatchIds
    const appliedIds = useComposerStore.getState().appliedPatchIds
    const pending = getPendingReviewPatches(patches, rejectedIds, appliedIds)
    const ar = useAgentRunStore.getState().activeRun
    if (!ar) return

    const reviewCtx = {
      activeRun: ar,
      patches,
      rejectedIds,
      appliedIds,
    }

    if (isRunEscalation(reviewCtx)) {
      if (ar.sessionId) {
        await clearApprovedPatches({
          sessionId: ar.sessionId,
          runId: ar.id,
          approvedPatchIds: appliedIds,
        })
      } else {
        clearComposerReviewState()
      }
      useComposerStore.getState().dismissPatchReview('done')

      if (ar.status === 'waiting_user' && ar.pendingApproval) {
        useAgentRunStore.getState().approvePending()
      } else if (ar.status === 'failed_needs_user') {
        const cleared = { ...ar, pendingApproval: undefined, updatedAt: Date.now() }
        useAgentRunStore.setState({ activeRun: cleared })
      }
      return
    }

    if (!hasPendingApproval(reviewCtx)) return

    const needsApply =
      ar.pendingApproval?.stepId === 'apply_patches' ||
      ar.pendingApproval?.stepId === 'low_confidence'

    if (needsApply && pending.length > 0) {
      await acceptAll()
      return
    }

    if (ar.status === 'waiting_user' && ar.pendingApproval) {
      if (ar.sessionId) {
        await clearApprovedPatches({
          sessionId: ar.sessionId,
          runId: ar.id,
          approvedPatchIds: appliedIds,
        })
      }
      useAgentRunStore.getState().approvePending()
    }
  }, [patches, acceptAll])

  const selectPatch = useCallback(
    (id: string) => {
      setSelectedPatchId(id)
    },
    [setSelectedPatchId]
  )

  const rejectOne = useCallback(
    (patchId: string) => {
      rejectPatch(patchId)
      const pending = getPendingReviewPatches(
        patches,
        [...rejectedPatchIds, patchId],
        appliedPatchIds
      )
      if (pending.length === 0) {
        void finishIfEmpty()
      }
    },
    [rejectPatch, patches, rejectedPatchIds, appliedPatchIds, finishIfEmpty]
  )

  return {
    pendingPatches,
    selectedPatchId,
    selectedPatch,
    selectedPending,
    selectPatch,
    acceptAll,
    applySelected,
    applySelectedById: applyOneById,
    rejectAll,
    rejectOne,
    continueRun,
    isApplying,
  }
}
