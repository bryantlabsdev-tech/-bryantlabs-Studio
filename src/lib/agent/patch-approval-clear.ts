import type { AgentPatch } from '@/types/agent'
import { db } from '@/db/database'
import { generateId } from '@/lib/utils'
import { routeStreamEntryToLiveUI } from '@/lib/agent/agent-live-stream'
import { logReviewApprovalDebug } from '@/lib/agent/patch-review'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAgentStore } from '@/store/useAgentStore'
import { useComposerStore } from '@/store/useComposerStore'

export interface PatchApprovalSnapshot {
  sessionPatchIds: string[]
  runPatchIds: string[]
  pendingApprovalStep: string | null
  composerAppliedIds: string[]
  composerRejectedIds: string[]
}

export function getPatchApprovalSnapshot(): PatchApprovalSnapshot {
  const ar = useAgentRunStore.getState().activeRun
  const session = useAgentStore.getState().session
  const composer = useComposerStore.getState()
  return {
    sessionPatchIds: session?.patches.map((p) => p.id) ?? [],
    runPatchIds: ar?.patches.map((p) => p.id) ?? [],
    pendingApprovalStep: ar?.pendingApproval?.stepId ?? null,
    composerAppliedIds: [...composer.appliedPatchIds],
    composerRejectedIds: [...composer.rejectedPatchIds],
  }
}

export interface ClearApprovedPatchesOpts {
  sessionId: string
  runId?: string
  approvedPatchIds: string[]
  resumePhase?: 'applying' | 'verifying'
}

/** In-memory + Zustand — safe to call from tests without IndexedDB. */
export function applyClearApprovedPatchesToStores(opts: ClearApprovedPatchesOpts): void {
  const approved = new Set(opts.approvedPatchIds)
  const resumePhase = opts.resumePhase ?? 'verifying'

  const live = useAgentStore.getState().session
  if (live?.id === opts.sessionId) {
    const nextPatches = live.patches.filter((p) => !approved.has(p.id))
    useAgentStore.setState({
      session: {
        ...live,
        patches: nextPatches,
        phase: nextPatches.length ? live.phase : 'applied',
        updatedAt: Date.now(),
      },
    })
  }

  const ar = useAgentRunStore.getState().activeRun
  if (ar && (!opts.runId || ar.id === opts.runId)) {
    useAgentRunStore.setState({
      activeRun: {
        ...ar,
        patches: ar.patches.filter((p) => !approved.has(p.id)),
        pendingApproval: undefined,
        updatedAt: Date.now(),
      },
    })
  }

  const composer = useComposerStore.getState()
  if (opts.approvedPatchIds.length) {
    composer.markPatchesApplied(opts.approvedPatchIds)
  }
  composer.dismissPatchReview(resumePhase)
}

async function persistClearedPatchesToDb(opts: ClearApprovedPatchesOpts): Promise<void> {
  const approved = new Set(opts.approvedPatchIds)

  try {
    const session = await db.agentSessions.get(opts.sessionId)
    if (session) {
      const nextPatches = session.patches.filter((p) => !approved.has(p.id))
      await db.agentSessions.put({
        ...session,
        patches: nextPatches,
        phase: nextPatches.length ? session.phase : 'applied',
        updatedAt: Date.now(),
      })
    }
  } catch {
    /* IndexedDB unavailable (e.g. vitest node env) — in-memory state already updated */
  }

  try {
    const ar = useAgentRunStore.getState().activeRun
    if (ar && (!opts.runId || ar.id === opts.runId)) {
      await db.agentRuns.put(ar)
    }
  } catch {
    /* ignore */
  }
}

/**
 * Single source of truth: remove approved patches from run, session, Dexie, and composer review UI.
 */
export async function clearApprovedPatches(opts: ClearApprovedPatchesOpts): Promise<void> {
  const before = getPatchApprovalSnapshot()
  logReviewApprovalDebug('clearApprovedPatches:before', {
    approvedPatchIds: opts.approvedPatchIds,
    sessionPatchIds: before.sessionPatchIds,
    runPatchIds: before.runPatchIds,
    pendingApprovalStep: before.pendingApprovalStep,
    composerAppliedIds: before.composerAppliedIds,
    composerRejectedIds: before.composerRejectedIds,
  })

  applyClearApprovedPatchesToStores(opts)
  await persistClearedPatchesToDb(opts)

  const after = getPatchApprovalSnapshot()
  logReviewApprovalDebug('clearApprovedPatches:after', {
    approvedPatchIds: opts.approvedPatchIds,
    sessionPatchCount: after.sessionPatchIds.length,
    runPatchCount: after.runPatchIds.length,
    pendingApprovalStep: after.pendingApprovalStep,
    sessionPatchIds: after.sessionPatchIds,
    runPatchIds: after.runPatchIds,
    composerAppliedIds: after.composerAppliedIds,
    composerRejectedIds: after.composerRejectedIds,
  })
}

export function emitPatchesAppliedToStream(fileCount: number): void {
  const message =
    fileCount === 1 ? 'Patches applied' : `Patches applied (${fileCount} files)`
  routeStreamEntryToLiveUI({
    id: generateId(),
    ts: Date.now(),
    type: 'action',
    message,
  })
}

/** Patches visible in review UI (excludes applied/rejected). */
export function filterPatchesForReview(
  patches: AgentPatch[],
  appliedIds: string[],
  rejectedIds: string[]
): AgentPatch[] {
  const applied = new Set(appliedIds)
  const rejected = new Set(rejectedIds)
  return patches.filter((p) => !applied.has(p.id) && !rejected.has(p.id))
}
