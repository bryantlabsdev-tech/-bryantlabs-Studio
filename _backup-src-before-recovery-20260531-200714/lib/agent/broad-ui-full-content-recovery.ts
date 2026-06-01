import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { RunApprovalMode } from '@/types/agent-run'
import {
  FAILED_NO_FULL_CONTENT_REASON,
  FAILED_NO_FULL_CONTENT_SUGGESTION,
  buildDirectFileUserPrompt,
  normalizeDirectFileRaw,
  runBroadUiDirectFileGeneration,
} from '@/lib/agent/broad-ui-direct-generation'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'

export {
  FAILED_NO_FULL_CONTENT_REASON,
  FAILED_NO_FULL_CONTENT_SUGGESTION,
  broadUiRecoveryTargetPaths,
  FAILED_NO_FULL_CONTENT_REASON as FAILED_NO_EDITS_REASON,
  FAILED_NO_FULL_CONTENT_SUGGESTION as FAILED_NO_EDITS_SUGGESTION,
} from '@/lib/agent/broad-ui-direct-generation'

export const buildDirectCompletionUserPrompt = buildDirectFileUserPrompt

export function normalizeDirectCompletionRaw(_path: string, raw: string): string {
  return normalizeDirectFileRaw(raw)
}

export interface BroadUiRecoveryDiagnostics {
  fullContentStallCount: number
  recoveryMode: 'directCompletion'
  providerUsedForRecovery: string
  appliedFromRawCompletion: boolean
  pathsAttempted: string[]
  pathsApplied: string[]
}

export interface BroadUiRecoveryResult {
  ok: boolean
  patches: AgentPatch[]
  appliedPaths: string[]
  steps: number
  diagnostics: BroadUiRecoveryDiagnostics
  failedNoEdits?: boolean
  failedNoEditsReason?: string
  suggestedRecoveryAction?: string
}

export interface AttemptBroadUiRecoveryOpts {
  project: ProjectProfile
  settings: AppSettings
  sessionId: string
  objective: string
  paths: string[]
  alreadyApplied: Set<string>
  fullContentStallCount: number
  approvalMode: RunApprovalMode
  workingMemory?: AgentWorkingMemory
  runCreatedFiles: Set<string>
  runCreatedFilePaths?: Iterable<string>
  allowDiskApply: boolean
  onStream?: (type: 'status' | 'retry' | 'edit', message: string) => void
  onDiagnostic?: (message: string) => void
}

/** After tool-loop stalls, generate raw file bodies and apply (delegates to direct generation). */
export async function attemptBroadUiFullContentRecovery(
  opts: AttemptBroadUiRecoveryOpts
): Promise<BroadUiRecoveryResult> {
  const paths = opts.paths.filter((p) => !opts.alreadyApplied.has(p))
  const diagnostics: BroadUiRecoveryDiagnostics = {
    fullContentStallCount: opts.fullContentStallCount,
    recoveryMode: 'directCompletion',
    providerUsedForRecovery: 'none',
    appliedFromRawCompletion: false,
    pathsAttempted: paths,
    pathsApplied: [],
  }

  if (!paths.length) {
    return {
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 0,
      diagnostics,
      failedNoEdits: true,
      failedNoEditsReason: FAILED_NO_FULL_CONTENT_REASON,
      suggestedRecoveryAction: FAILED_NO_FULL_CONTENT_SUGGESTION,
    }
  }

  opts.onStream?.('status', 'Broad UI recovery: direct file completion (no tool JSON)')
  opts.onDiagnostic?.(
    `[broad-ui-recovery] fullContentStallCount=${opts.fullContentStallCount} recoveryMode=directCompletion`
  )

  const result = await runBroadUiDirectFileGeneration({
    project: opts.project,
    settings: opts.settings,
    sessionId: opts.sessionId,
    objective: opts.objective,
    allowedEditFiles: paths,
    targetPaths: paths,
    alreadyApplied: opts.alreadyApplied,
    approvalMode: opts.approvalMode,
    workingMemory: opts.workingMemory,
    runCreatedFiles: opts.runCreatedFiles,
    runCreatedFilePaths: opts.runCreatedFilePaths,
    allowDiskApply: opts.allowDiskApply,
    onStream: opts.onStream,
    onDiagnostic: opts.onDiagnostic,
  })

  diagnostics.providerUsedForRecovery = result.lastProviderUsed
  diagnostics.pathsApplied = result.appliedPaths
  diagnostics.appliedFromRawCompletion = result.ok

  opts.onDiagnostic?.(
    `[broad-ui-recovery] providerUsedForRecovery=${diagnostics.providerUsedForRecovery} ` +
      `appliedFromRawCompletion=${diagnostics.appliedFromRawCompletion} ` +
      `pathsApplied=${diagnostics.pathsApplied.join(',') || 'none'}`
  )

  return {
    ok: result.ok,
    patches: result.patches,
    appliedPaths: result.appliedPaths,
    steps: result.steps,
    diagnostics,
    ...(result.ok
      ? {}
      : {
          failedNoEdits: true,
          failedNoEditsReason: result.failureReason ?? FAILED_NO_FULL_CONTENT_REASON,
          suggestedRecoveryAction: FAILED_NO_FULL_CONTENT_SUGGESTION,
        }),
  }
}

export function shouldSkipBuildForBroadUiNoEdits(opts: {
  objective: string
  changedFilesCount: number
  isErrorFix?: boolean
}): boolean {
  if (opts.isErrorFix) return false
  if (opts.changedFilesCount > 0) return false
  return isBroadUiRebuildIntent(opts.objective)
}
