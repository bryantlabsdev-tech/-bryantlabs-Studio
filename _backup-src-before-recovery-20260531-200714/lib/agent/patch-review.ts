import type { AgentPatch } from '@/types/agent'
import type { AgentRun } from '@/types/agent-run'
import { computeLineDiff } from '@/lib/agent/diff'
import { summarizePatchConfidence } from '@/lib/agent/confidence'
import { canUseComposerReview, type ComposerState } from '@/store/useComposerStore'
import { useComposerStore } from '@/store/useComposerStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { invalidateRepoFileIndex } from '@/hooks/useRepoFileIndex'
import { useAppStore } from '@/store/useAppStore'

const REVIEW_DEBUG_KEY = 'bl-review-approval-debug'
const DEFAULT_PATCH_CONFIDENCE: AgentPatch['confidence'] = {
  score: 0,
  label: 'Unknown',
  explanation: 'Confidence metadata unavailable for this patch.',
  reasons: ['Confidence was not provided by the patch generator.'],
  fileVerified: false,
  logicBasis: 'inferred',
  verifiedAspects: [],
  inferredAspects: ['Patch metadata incomplete'],
  isUncertainFile: true,
}

export function isReviewApprovalDebugEnabled(): boolean {
  try {
    return localStorage.getItem(REVIEW_DEBUG_KEY) === '1'
  } catch {
    return false
  }
}

export function logReviewApprovalDebug(label: string, data: Record<string, unknown>): void {
  if (!isReviewApprovalDebugEnabled()) return
  console.debug(`[review-approval] ${label}`, data)
}

/** Patches still in the active review queue (not rejected or already applied). */
export function getPendingReviewPatches(
  patches: AgentPatch[],
  rejectedIds: string[],
  appliedIds: string[]
): AgentPatch[] {
  return patches
    .filter((p) => !rejectedIds.includes(p.id) && !appliedIds.includes(p.id))
    .map((p) => (p.confidence ? p : { ...p, confidence: DEFAULT_PATCH_CONFIDENCE }))
}

/** Merge session patches with live run patches (run wins on id conflict). */
export function mergeAgentPatches(
  sessionPatches: AgentPatch[],
  runPatches: AgentPatch[]
): AgentPatch[] {
  if (!runPatches.length) return sessionPatches
  if (!sessionPatches.length) return runPatches
  const byId = new Map(sessionPatches.map((p) => [p.id, p]))
  for (const p of runPatches) byId.set(p.id, p)
  return [...byId.values()]
}

/** Steps that require approving concrete file patches before the run continues. */
export const PATCH_APPROVAL_STEP_IDS = new Set(['apply_patches', 'low_confidence'])

export function isPatchApprovalStep(stepId: string | undefined): boolean {
  return !!stepId && PATCH_APPROVAL_STEP_IDS.has(stepId)
}

/** True only when there are pending patches and the run is waiting on patch approval. */
export function hasPendingApproval(opts: {
  activeRun: AgentRun | null
  patches: AgentPatch[]
  rejectedIds: string[]
  appliedIds: string[]
}): boolean {
  const ar = opts.activeRun
  if (!ar?.pendingApproval) return false
  if (ar.status !== 'waiting_user') return false
  if (!isPatchApprovalStep(ar.pendingApproval.stepId)) return false

  const pending = getPendingReviewPatches(opts.patches, opts.rejectedIds, opts.appliedIds)
  return pending.length > 0
}

/**
 * Run needs user continuation without patch approval (retries exhausted, escalation, retry gate).
 * Shows Continue / Stop — not Approve all / Reject all.
 */
export function isRunEscalation(opts: {
  activeRun: AgentRun | null
  patches: AgentPatch[]
  rejectedIds: string[]
  appliedIds: string[]
}): boolean {
  const ar = opts.activeRun
  if (!ar) return false

  const pendingCount = getPendingReviewPatches(
    opts.patches,
    opts.rejectedIds,
    opts.appliedIds
  ).length

  if (ar.status === 'failed_needs_user') return true

  if (ar.status === 'waiting_user' && ar.pendingApproval && pendingCount === 0) {
    return true
  }

  return false
}

export function getEscalationMessage(
  activeRun: AgentRun | null,
  opts?: {
    patches: AgentPatch[]
    rejectedIds: string[]
    appliedIds: string[]
  }
): string | null {
  if (!activeRun) return null
  const patches = opts?.patches ?? activeRun.patches
  const rejectedIds = opts?.rejectedIds ?? []
  const appliedIds = opts?.appliedIds ?? []
  if (
    !isRunEscalation({
      activeRun,
      patches,
      rejectedIds,
      appliedIds,
    })
  ) {
    return null
  }
  return activeRun.pendingApproval?.message ?? activeRun.error ?? 'Agent needs your help'
}

/** Review-ready: patches exist and composer is in review (not blocked by active work). */
export function isReviewReadyForPatches(opts: {
  composer: ComposerState
  pendingPatchCount: number
  externalBusy: boolean
}): boolean {
  if (opts.pendingPatchCount === 0) return false
  return canUseComposerReview(opts.composer, opts.pendingPatchCount, opts.externalBusy)
}

/** Whether patch review / apply controls should render. */
export function shouldShowReviewControls(opts: {
  composer: ComposerState
  patchCount: number
  externalBusy: boolean
  activeRun: AgentRun | null
  pendingPatchCount: number
  waitingForApproval: boolean
}): boolean {
  const { composer, patchCount, externalBusy, pendingPatchCount, waitingForApproval } = opts

  if (waitingForApproval) return pendingPatchCount > 0

  if (pendingPatchCount === 0) return false

  return (
    isReviewReadyForPatches({ composer, pendingPatchCount, externalBusy }) ||
    (composer.phase === 'review' && patchCount > 0) ||
    (composer.phase === 'done' && pendingPatchCount > 0)
  )
}

/** Escalation footer (Continue / Stop) when the run failed or needs help without patches. */
export function shouldShowEscalationControls(opts: {
  activeRun: AgentRun | null
  patches: AgentPatch[]
  rejectedIds: string[]
  appliedIds: string[]
}): boolean {
  return isRunEscalation(opts)
}

/** Strip stale pendingApproval when no patches remain (avoids “0 files pending”). */
/** Autonomous run waiting on engine gate — engine verify path owns post-apply checks. */
export function shouldSkipComposerVerificationForRun(activeRun: AgentRun | null): boolean {
  if (!activeRun) return false
  return (
    activeRun.status === 'waiting_user' &&
    !!activeRun.pendingApproval &&
    isPatchApprovalStep(activeRun.pendingApproval.stepId)
  )
}

export function normalizeRunApprovalState(
  run: AgentRun,
  pendingPatchCount: number
): Partial<AgentRun> {
  if (!run.pendingApproval) return {}
  if (pendingPatchCount > 0 && isPatchApprovalStep(run.pendingApproval.stepId)) return {}
  if (run.status === 'failed_needs_user' && pendingPatchCount === 0) {
    return { pendingApproval: undefined }
  }
  if (
    run.status === 'waiting_user' &&
    isPatchApprovalStep(run.pendingApproval.stepId) &&
    pendingPatchCount === 0
  ) {
    return { pendingApproval: undefined }
  }
  return {}
}

export interface PatchReviewStats {
  fileCount: number
  changedLines: number
  averageConfidence: number | null
  minScore: number | null
}

export function computePatchReviewStats(patches: AgentPatch[]): PatchReviewStats {
  const summary = summarizePatchConfidence(patches)
  let changedLines = 0
  for (const p of patches) {
    const before = p.beforeContent ?? ''
    const after = p.action === 'delete' ? '' : p.content
    const lines = p.diffLines ?? computeLineDiff(before, after)
    changedLines += lines.filter((l) => l.type !== 'context').length
  }
  return {
    fileCount: patches.length,
    changedLines,
    averageConfidence: patches.length ? summary.averageScore : null,
    minScore: patches.length ? summary.minScore : null,
  }
}

/** Refresh workspace UI after patches are written to disk. */
export async function refreshWorkspaceAfterPatchApply(
  projectId: string,
  changedPaths: string[]
): Promise<void> {
  invalidateRepoFileIndex(projectId)
  await useAppStore.getState().reloadRepoMeta()
  useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  useDesktopStore.getState().bumpPreviewReload()

  const editor = useEditorStore.getState()
  for (const path of changedPaths) {
    const tab = editor.tabs.find((t) => t.path === path)
    if (tab) {
      try {
        await editor.openFile(projectId, path)
      } catch {
        /* tab may be stale */
      }
    }
  }
}

export function clearComposerReviewState(): void {
  const store = useComposerStore.getState()
  store.clearPatchReview()
  store.setPhase('done')
}
