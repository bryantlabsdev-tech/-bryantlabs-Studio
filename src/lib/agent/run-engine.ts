import type { AppSettings, ProjectProfile } from '@/types'
import type {
  AgentProviderOverride,
  AgentRun,
  AgentRunStatus,
  AgentResult,
  RunApprovalMode,
  StreamEntry,
  StructuredDiagnostic,
} from '@/types/agent-run'
import { RunPausedForLaterError } from '@/lib/agent/run-paused-error'
import { OpenRouterModelUnavailableError } from '@/lib/ai/openrouter-errors'
import { LOG_GENERATION_STARTED } from '@/lib/agent/deterministic-greenfield-agent-plan'
import { generateAgentPlan } from '@/lib/agent/plan'
import { isSubstantiveUserPrompt, logPlannerSkipped } from '@/lib/agent/user-prompt'
import { loadFileContentFromIndex, PatchGenerationError } from '@/lib/agent/patch'
import {
  applyPatchesToRepo,
  inferEditStrategyFromPatches,
  PatchPersistenceError,
} from '@/lib/agent/apply'
import { patchContentMatchesDisk } from '@/lib/agent/patch-persistence'
import { mergeSuggestedCommands } from '@/lib/agent/commands'
import { evaluateCommand } from '@/lib/agent/safe-command-policy'
import { buildExecutionPlanFromAgentPlan } from '@/lib/agent/execution-plan'
import {
  createPrePatchCheckpoint,
  createPostApplyCheckpoint,
  restoreCheckpoint,
} from '@/lib/agent/checkpoints'
import {
  createEmptyTaskMemory,
  recordRetry,
  buildReasoningSummary,
  shouldAskUser,
  appendMemoryNote,
} from '@/lib/agent/run-memory'
import {
  commandTimeoutFromBudget,
  runAgentCommand,
} from '@/lib/agent/command-runner'
import {
  AgentRunPreflightError,
  ensureProjectReadyForAgentRun,
} from '@/lib/agent/agent-run-preflight'
import { buildAgentRunFailureReport } from '@/lib/agent/agent-run-failure-report'
import {
  formatDiagnosticsForPrompt,
  hasBlockingErrors,
  parseStructuredDiagnostics,
} from '@/lib/workspace/structured-diagnostics'
import { getRelatedFilesForPath } from '@/lib/workspace/related-files'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { persistPlan, persistPatches } from '@/store/useAgentStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { generateId } from '@/lib/utils'
import { db } from '@/db/database'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import {
  AGENT_MAX_RELATED_FILES,
  AGENT_RELATED_TRACE_LIMIT,
} from '@/lib/agent/agent-behavior'
import {
  shouldAutoApplyPatches,
  shouldAutoRunCommand,
  shouldPauseForLowConfidence,
  toRunApprovalMode,
} from '@/lib/agent/approval-mode'
import { buildRunCompletionSummary } from '@/lib/agent/run-completion-summary'
import { inspectPreviewDom } from '@/lib/agent/preview-verification'
import { inspectPreviewDomMulti } from '@/lib/agent/preview-verification/multi-route'
import {
  RunProgressTracker,
  fingerprintProjectFiles,
  diagnosticsSignature,
  NO_PROGRESS_USER_MESSAGE,
} from '@/lib/agent/progress-detector'
import {
  advanceRunEditStrategy,
  strategyLabel,
  type RunEditStrategyLevel,
} from '@/lib/agent/edit-strategy-escalation'
import {
  initRunTelemetry,
  recordRunTelemetry,
  mergeToolLoopTelemetryIntoRun,
  formatRunTelemetrySummary,
} from '@/lib/agent/run-telemetry'
import {
  ensureShadowBaseline,
  releaseShadowBaseline,
  runUnifiedShadowVerification,
  shadowNoteForStream,
} from '@/lib/agent/shadow-verify'
import { appendRunGraphNode } from '@/lib/agent/run-graph'
import {
  buildVerificationRetryPrompt,
  detectVerifierProfile,
  extractTaskRequirements,
  resolveVerifierProfileForObjective,
  loadVerificationFileContents,
  taskStatusToRunStatus,
  VERIFIER_ERROR_USER_MESSAGE,
  verifyTaskOutcome,
} from '@/lib/agent/task-verification'
import type { RunTechnicalStatus } from '@/lib/agent/task-verification'
import { selectedVerifierLogLine } from '@/lib/agent/task-verification/task-type-lock'
import { gateOnUserApproval } from '@/lib/agent/approval-gate'
import { buildFastTierTechnicalStatus } from '@/lib/agent/fast-tier-verify'
import { normalizeRunStatusAfterLoopExit } from '@/lib/agent/run-status-sync'
import {
  ensureDevServerAndPreview,
  bumpPreviewAfterEdits,
  restartDevServerIfCrashed,
} from '@/lib/agent/preview-loop'
import {
  buildRunMemoryPrompt,
  isRepeatedErrorSignature,
  recordCommandInMemory,
} from '@/lib/agent/run-context'
import type { AgentPlan } from '@/types/agent'
import {
  createRunLifecycleGuard,
  resolvePlanningNoProgressMs,
  type RunLifecycleCheckContext,
  type RunStopDecision,
} from '@/lib/agent/run-lifecycle-guard'
import { validatePatchBatch } from '@/lib/agent/patch-validate'
import { runToolLoop } from '@/lib/agent/tool-loop/run-tool-loop'
import {
  isInternalAgentSourceError,
  parseInternalAgentSourceError,
  formatInternalAgentSourceErrorLog,
  formatInternalAgentSourceFailureMessage,
} from '@/lib/agent/internal-agent-source-error'
import { attemptInternalAgentSelfRepair } from '@/lib/agent/internal-agent-self-repair-client'
import { InternalAgentSourceErrorTracker } from '@/lib/agent/internal-agent-source-error-tracker'
import {
  runGreenfieldBuildPipeline,
  formatGreenfieldBuildPipelineLog,
} from '@/lib/agent/greenfield-build-pipeline'
import {
  isGreenfieldOutcomeSatisfied,
  formatGreenfieldOutcomeGateLog,
} from '@/lib/agent/greenfield-outcome-gate'
import type { GreenfieldAppPlan } from '@/lib/agent/greenfield-planner'
import {
  applyGreenfieldPlanFileExpansion,
  resolveGreenfieldGenerationFilePaths,
} from '@/lib/agent/greenfield-generation-paths'
import {
  runGreenfieldAppAssembly,
  formatAppAssemblyPhaseLog,
} from '@/lib/agent/app-tsx-assembly'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import { greenfieldAppNeedsReassembly } from '@/lib/agent/greenfield-lib-signature-validation'
import {
  requiresGreenfieldAppIntegration,
  resolveGreenfieldAppEntryPath,
} from '@/lib/agent/app-tsx-greenfield-placeholder'
import { AgentStageTimeoutError } from '@/lib/agent/agent-stage-timeout'
import {
  createPostScaffoldPlanningWatchdog,
  runPostScaffoldHandoff,
} from '@/lib/agent/post-scaffold-continuation'
import { userIntentObjectiveForRouting } from '@/lib/agent/greenfield-run-state'
import {
  filterFileMapToChildProject,
  getGreenfieldChildProjectRelDir,
  rewriteGreenfieldPathsForChildProject,
  shouldIsolateGreenfieldInChildProject,
} from '@/lib/agent/greenfield-child-project'
import {
  effectiveMaxRunAttempts,
  effectiveOutcomeAttemptCap,
  requiresFullGreenfieldVerification,
} from '@/lib/agent/greenfield-run-policy'
import {
  formatCursorParityReport,
  greenfieldSuccessParityDimensions,
} from '@/lib/agent/cursor-parity-report'
import { formatAgentCycleLog } from '@/lib/agent/agent-task-cycle'
import {
  FAILED_NO_EDITS_REASON,
  FAILED_NO_EDITS_SUGGESTION,
  shouldSkipBuildForBroadUiNoEdits,
} from '@/lib/agent/broad-ui-full-content-recovery'
import { useComposerStore } from '@/store/useComposerStore'
import { isOfflineMode, OFFLINE_MODE_NPM_MESSAGE } from '@/lib/local-runtime'
import { useAppStore } from '@/store/useAppStore'
import {
  emitStatusStep,
  emitRollbackStep,
  focusDiagnosticsPanel,
  openEditedFileInEditor,
  syncActivityFromRunStatus,
} from '@/lib/agent/composer-stream'
import { emitRunCompletionSummaryCard } from '@/lib/agent/agent-live-stream'
import {
  parseUserAllowedPathsFromTask,
  resolveUserScopedPaths,
  buildUserFileScopePromptNote,
} from '@/lib/agent/user-file-scope'
import type { ErrorFixTarget } from '@/lib/agent/error-fix-target'
import { buildAgentRunContextBlock } from '@/lib/agent/agent-run-context'
import { seedCurrentGoalIfEmpty } from '@/lib/projects'
import { mergePreEditIntoContext, runPreEditScan } from '@/lib/agent/pre-edit-scan'
import { ensurePlanScheduledFilesCreated } from '@/lib/agent/plan-create-files'
import { getPlanCreatePaths } from '@/lib/agent/plan-classification'
import {
  buildFocusedVerificationCommands,
  formatVerificationProgressLabel,
} from '@/lib/agent/focused-verification'
import {
  isCalculatorUiObjective,
} from '@/lib/agent/calculator-ui-contract'
import {
  createFreshDomainRunContext,
  formatDomainRoutingLogLine,
} from '@/lib/agent/app-intent'
import {
  buildConstraintPromptBlock,
  parseEditConstraints,
  type EditConstraintPolicy,
} from '@/lib/agent/edit-constraints'
import {
  buildErrorFixBatch,
  buildErrorFixBatchPromptNote,
} from '@/lib/agent/error-fix-batch'
import {
  buildEditTargetingPromptNote,
  resolveFollowUpEditCandidates,
} from '@/lib/agent/edit-targeting'
import {
  mergeRunProjectState,
  snapshotProjectStateFromRun,
} from '@/lib/agent/run-project-state'
import {
  buildVerificationRegressionNote,
  mergeDiagnosticsForRepair,
  recordFileRolesInState,
  resolveConstraintsWithProjectState,
  resolveDomainRunContextWithState,
  snapshotConstraintsForState,
  touchProjectStateRouting,
} from '@/lib/agent/run-project-state-ops'
import {
  effectiveRoutingObjective,
  isEffectiveGreenfieldCreate,
  shouldEnforceFullOutcomeChecklist,
  shouldRunGreenfieldMandatoryPipeline,
  shouldUseGreenfieldOutcomeGate,
} from '@/lib/agent/run-routing-context'
import { constrainPlanToErrorFixTargets } from '@/lib/agent/error-fix-target'
import {
  isSoftVerificationCheckId,
} from '@/lib/agent/greenfield-outcome-gate'
import {
  buildUiOnlyRepairPrompt,
  shouldRepairUiOnly,
} from '@/lib/agent/ui-only-repair'
import {
  buildGenericProductBlueprint,
  sortBroadUiGenerationOrder,
} from '@/lib/agent/generic-product-blueprint'
import {
  ensureGenericWorkspaceScaffold,
  GreenfieldScaffoldError,
} from '@/lib/agent/generic-scaffold-flow'
import {
  formatGreenfieldDetectionLog,
  isGreenfieldCreatePrompt,
  resolveGreenfieldWorkspaceState,
  shouldAutoScaffoldWorkspace,
} from '@/lib/agent/greenfield-detection'
import { buildGenericProductPlanPromptBlock } from '@/lib/agent/generic-product-planning'
import {
  formatGreenfieldRunHints,
  recommendPerformanceTierForScaffold,
} from '@/lib/agent/greenfield-run-policy'
import {
  buildPostScaffoldAgentPlan,
  POST_SCAFFOLD_BROAD_GENERATION_LOG,
  POST_SCAFFOLD_GENERATION_STARTED_LOG,
  POST_SCAFFOLD_PLAN_REBUILT_LOG,
  SCAFFOLD_WITHOUT_GENERATION_MSG,
  shouldUsePostScaffoldDeterministicPlan,
} from '@/lib/agent/post-scaffold-pipeline'
import {
  isOutcomeVerificationSatisfied,
  shouldRetryUiFixNotNoProgress,
  shouldSuppressNoProgressRollback,
} from '@/lib/agent/calculator-ui-contract'
import {
  compareCalculatorDomVerification,
  scoreCalculatorDomSnapshot,
} from '@/lib/agent/calculator-ui-regression'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import { tryApplyAppTs2652Repair } from '@/lib/agent/diagnostics/apply-app-ts2652-repair'
import { tryApplyDependencyAwareRepair } from '@/lib/agent/diagnostics/apply-dependency-aware-repair'
import {
  createAdaptiveBudget,
  evaluateBudget,
  formatBudgetDecisionLog,
  recordProgress,
  type AdaptiveBudgetState,
} from '@/lib/agent/adaptive-budget'
import {
  findPrimaryTs2872Diagnostic,
  tryApplyTs2872SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts2872-surgical-repair'
import {
  findPrimaryTs2454Diagnostic,
  tryApplyTs2454SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts2454-surgical-repair'
import {
  findAllTs7006Diagnostics,
  tryApplyAllTs7006SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts7006-surgical-repair'
import {
  findPrimaryTs2322Diagnostic,
  tryApplyAllTs2322SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts2322-surgical-repair'
import { tryApplyMinimalSafeAppPatch } from '@/lib/agent/diagnostics/apply-minimal-safe-app'
import { isAppTs2652Diagnostic } from '@/lib/agent/app-tsx-declarations'
import {
  enrichDiagnosticsFromCommandOutput,
  mergeStructuredDiagnostics,
} from '@/lib/agent/diagnostics/parse-typescript-output'
import {
  buildDiagnosticMemoryPrompt,
  getNextRepairStrategy,
  recordTsRepairAttempt,
} from '@/lib/agent/diagnostics/repair-diagnostic-memory'
import {
  buildRepairStrategyObjective,
  noteRepairOutcome,
  selectRepairStrategy,
  shouldBlockFullRegeneration,
} from '@/lib/agent/diagnostics/repair-strategy-selection'
import {
  normalizeTsErrorSignature,
  type RepairStrategyLevel,
} from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  buildRepeatedErrorBlockerMessage,
  buildTargetedRepairVerifyCommands,
  formatRepairProgressLabel,
} from '@/lib/agent/targeted-error-repair'

export interface RunEngineOptions {
  project: ProjectProfile
  settings: AppSettings
  sessionId: string
  objective: string
  isErrorFix?: boolean
  approvalMode?: RunApprovalMode
  providerOverride?: AgentProviderOverride
  maxAttempts?: number
  uncertaintyThreshold?: number
}

export type RunEngineCallbacks = {
  onRunUpdate: (run: AgentRun) => void | Promise<void>
  onStream: (entry: StreamEntry) => void
  shouldContinue: () => boolean
  isPaused?: () => boolean
  waitForApproval?: (message: string) => Promise<boolean>
}

async function waitWhilePaused(
  isPaused?: () => boolean,
  onTick?: () => void,
  onEnter?: () => void
) {
  let entered = false
  while (isPaused?.()) {
    if (!entered) {
      entered = true
      onEnter?.()
    }
    onTick?.()
    await new Promise((r) => setTimeout(r, 400))
  }
}

function stream(
  cb: RunEngineCallbacks,
  type: StreamEntry['type'],
  message: string
): StreamEntry {
  const entry: StreamEntry = { id: generateId(), ts: Date.now(), type, message }
  cb.onStream(entry)
  return entry
}

function patchRun(run: AgentRun, partial: Partial<AgentRun>): AgentRun {
  return { ...run, ...partial, updatedAt: Date.now() }
}

export function reconcileRunArtifactsAfterRollback(
  changedFiles: string[],
  patches: AgentRun['patches'],
  restoredFiles: string[]
): {
  changedFiles: string[]
  patches: AgentRun['patches']
  rolledBackPatchCount: number
} {
  const restoredSet = new Set(restoredFiles)
  if (restoredSet.size === 0) {
    return { changedFiles: [...new Set(changedFiles)], patches, rolledBackPatchCount: 0 }
  }

  const remainingChangedFiles = [...new Set(changedFiles)].filter((p) => !restoredSet.has(p))
  const remainingPatches = patches.filter((p) => !restoredSet.has(p.path))
  const rolledBackPatchCount = patches.length - remainingPatches.length

  return {
    changedFiles: remainingChangedFiles,
    patches: remainingPatches,
    rolledBackPatchCount,
  }
}

async function persistRun(run: AgentRun) {
  await db.agentRuns.put(run)
}

function agentPlanHasGenerationTargets(plan: AgentPlan): boolean {
  return (
    (plan.filesLikelyChanged?.length ?? 0) > 0 ||
    (plan.fileClassification?.createNewFiles?.length ?? 0) > 0 ||
    (plan.fileClassification?.editExistingFiles?.length ?? 0) > 0
  )
}

export async function executeAgentRun(
  run: AgentRun,
  options: RunEngineOptions,
  callbacks: RunEngineCallbacks
): Promise<AgentResult> {
  let { project } = options
  const { settings, sessionId } = options
  const baseObjective = options.objective

  if (!isSubstantiveUserPrompt(baseObjective)) {
    logPlannerSkipped('guard', baseObjective)
    const result = cancelledResult(run)
    await callbacks.onRunUpdate({ ...run, status: 'cancelled', error: undefined })
    return result
  }

  let objective = options.objective
  let isErrorFix = options.isErrorFix ?? false
  const execBudget = getActiveAgentExecutionBudget()
  const threshold = options.uncertaintyThreshold ?? 45
  const approvalMode = toRunApprovalMode(options.approvalMode ?? run.approvalMode)
  const errorFixMaxAttempts = execBudget.maxErrorRepairAttempts
  // Adaptive budget (Phase D): extends repair attempts while the build keeps
  // making measurable progress (errors shrinking / files applied), stops on
  // sustained no-progress or a hard ceiling so long builds finish instead of
  // being killed mid-progress.
  let adaptiveRepairBudget: AdaptiveBudgetState = createAdaptiveBudget({
    baseMaxRepairAttempts: errorFixMaxAttempts,
    baseWallClockMs: execBudget.runWallClockMs,
    hardMaxWallClockMs: Math.max(execBudget.runWallClockMs * 2, 30 * 60 * 1000),
  })

  let projectState = mergeRunProjectState(
    run.projectState,
    snapshotProjectStateFromRun(
      run,
      createFreshDomainRunContext(baseObjective),
      parseEditConstraints(baseObjective)
    )
  )
  let domainCtx = resolveDomainRunContextWithState(baseObjective, projectState)
  let editConstraints = resolveConstraintsWithProjectState(baseObjective, projectState)
  projectState = touchProjectStateRouting(projectState, baseObjective)
  projectState = mergeRunProjectState(projectState, {
    persistedConstraints: snapshotConstraintsForState(editConstraints),
  })
  const maxAttempts = effectiveMaxRunAttempts({
    baseMax: options.maxAttempts ?? execBudget.maxRunAttempts,
    runStartedAsGreenfield: domainCtx.runStartedAsGreenfield,
  })
  const outcomeAttemptCap = effectiveOutcomeAttemptCap({
    maxAttempts,
    runStartedAsGreenfield: domainCtx.runStartedAsGreenfield,
  })
  const useFullVerification = requiresFullGreenfieldVerification({
    runStartedAsGreenfield: domainCtx.runStartedAsGreenfield,
    lightVerification: execBudget.lightVerification,
  })
  const genericBlueprint =
    domainCtx.scaffoldMode && domainCtx.appIntent === 'generic_react_app'
      ? buildGenericProductBlueprint(baseObjective)
      : null
  let scaffoldJustCompleted = false
  let scaffoldNpmInstallComplete = false
  let greenfieldPlannerPlan: GreenfieldAppPlan | undefined
  let postScaffoldStageAt = 0
  let postScaffoldWatchdogActive = false
  let postScaffoldAbort: GreenfieldScaffoldError | undefined
  const postScaffoldPlanningWatchdog = createPostScaffoldPlanningWatchdog({
    getActive: () => postScaffoldWatchdogActive,
    getStatus: () => current.status,
    getLastStageAt: () => postScaffoldStageAt,
    touchStage: () => {
      postScaffoldStageAt = Date.now()
    },
    onAbort: (detail) => {
      postScaffoldAbort = new GreenfieldScaffoldError(
        `Post-scaffold planning did not progress: ${detail}`,
        'post_scaffold_handoff_timeout',
        'Retry the run or check Settings → Rescan index.'
      )
    },
  })
  const assertPostScaffoldNotTimedOut = () => {
    if (postScaffoldAbort) throw postScaffoldAbort
  }
  let current = {
    ...run,
    maxAttempts,
    uncertaintyThreshold: threshold,
    approvalMode,
    requirements: undefined,
    verifierProfileId: undefined,
    taskVerification: undefined,
    taskStatus: undefined,
  }
  let installRan = false
  let devServerStarted = false
  let previewUpdated = false
  let errorFixAttempts = 0
  let outcomeAttemptCount = 0
  // Dependency-aware repair (Phase A): bounded rounds of missing-module creation.
  const MAX_DEPENDENCY_REPAIR_ROUNDS = 4
  let dependencyRepairRounds = 0
  let dependencyRepairExhausted = false
  let skipNextAttemptIncrement = false
  let lastShadowLayoutChanged: boolean | undefined
  let lastShadowSummary: string | undefined
  let uiRepairBaselineDomScore: number | undefined
  let uiRepairBaselineDomSnapshot: PreviewDomSnapshot | undefined
  let editStrategy: RunEditStrategyLevel = 'surgical'
  let repairStrategyLevel: RepairStrategyLevel = 'targeted_patch'
  let blockFullRegeneration = false
  let diagnosticsBeforeRepair: StructuredDiagnostic[] = []
  let forceDeterministicTemplate = false
  let greenfieldBuildPipelineOk = true
  const progressTracker = new RunProgressTracker()
  const changedFiles: string[] = []
  // Non-fatal notices surfaced after the core task already succeeded
  // (e.g. an optional cloud-provider timeout during a polish phase).
  const runNotices: string[] = []
  // Engine accepted a working app (build + preview healthy) despite strict DOM
  // heuristics not passing — show success-with-warnings, never a false failure.
  let acceptedWithSoftWarnings = false
  const internalSourceErrorTracker = new InternalAgentSourceErrorTracker()

  initRunTelemetry(run.id, settings.model)

  const runStartedAt = run.startedAt ?? Date.now()

  const streamStatus = (message: string): StreamEntry =>
    stream(callbacks, 'status', message)

  const runGuard = createRunLifecycleGuard({
    runId: run.id,
    startedAt: runStartedAt,
    wallClockMs: execBudget.runWallClockMs,
    planningNoProgressMs: resolvePlanningNoProgressMs(),
    onLog: streamStatus,
  })

  const lifecycleCtx = (): RunLifecycleCheckContext => ({
    status: current.status,
    plannedPaths: current.plan?.filesLikelyChanged?.map((f) => f.path),
    appliedPaths: [...current.appliedEdits],
    providersTried: current.resolvedProvider ? [current.resolvedProvider] : [],
    lastError: current.error,
  })

  const emit = (type: StreamEntry['type'], message: string): StreamEntry => {
    runGuard.noteLog(message)
    return stream(callbacks, type, message)
  }

  async function stopRunForLifecycle(stop: RunStopDecision): Promise<AgentResult> {
    runGuard.logRunStopped(stop)
    const summary = runGuard.formatFailureSummary(stop, lifecycleCtx())
    emit('status', summary.split('\n').slice(0, 16).join('\n'))
    await push({ status: 'failed', error: summary.slice(0, 2000) }, 'failed')
    return {
      ok: false,
      runId: current.id,
      status: 'failed',
      summary,
      changedFiles: [...new Set(changedFiles)],
      commandsRun: current.commandsRun,
      attempts: current.attemptCount,
      confidence: current.confidence,
      diagnosticsRemaining: current.lastDiagnostics.filter((d) => d.severity === 'error')
        .length,
    }
  }

  async function checkRunLifecycleOrNull(): Promise<AgentResult | null> {
    runGuard.setPhaseFromStatus(current.status)
    const stop = runGuard.evaluate(lifecycleCtx())
    if (!stop) return null
    return stopRunForLifecycle(stop)
  }

  const graph = (partial: Parameters<typeof appendRunGraphNode>[1]) =>
    appendRunGraphNode(current.runGraph, partial)

  const push = async (partial: Partial<AgentRun>, status?: AgentRunStatus) => {
    if (partial.lastDiagnostics?.length) {
      projectState = mergeRunProjectState(projectState, {
        lastDiagnostics: partial.lastDiagnostics,
      })
    }
    if (partial.changedFiles?.length) {
      projectState = mergeRunProjectState(projectState, {
        changedFiles: partial.changedFiles,
      })
      projectState = recordFileRolesInState(projectState, partial.changedFiles)
    }
    if (partial.taskVerification) {
      projectState = mergeRunProjectState(projectState, {
        lastTaskStatus: partial.taskStatus ?? current.taskStatus,
        lastVerification: {
          taskStatus: partial.taskVerification.taskStatus,
          missingRequired: partial.taskVerification.missingRequired,
        },
      })
    }
    projectState = mergeRunProjectState(projectState, {
      constraintSummary: editConstraints.summary,
      persistedConstraints: snapshotConstraintsForState(editConstraints),
    })
    current = patchRun(current, {
      ...partial,
      projectState,
      ...(status ? { status } : {}),
      streamLog: [...current.streamLog, ...(partial.streamLog ?? [])].slice(-120),
    })
    if (status) {
      current.status = status
      syncActivityFromRunStatus(status)
    }
    current.reasoningSummary = buildReasoningSummary(
      objective,
      current.taskMemory,
      current.retryHistory,
      current.confidence
    )
    await persistRun(current)
    await callbacks.onRunUpdate(current)
  }

  async function failForInternalAgentSourceError(e: unknown): Promise<AgentResult | null> {
    if (!isInternalAgentSourceError(e)) return null
    const parsed = parseInternalAgentSourceError(e)
    if (!parsed) return null

    const occurrence = internalSourceErrorTracker.occurrenceCount(parsed)
    const isRepeat = occurrence >= 2
    emit('status', formatInternalAgentSourceErrorLog(parsed))

    let userMessage: string
    if (isRepeat) {
      userMessage = formatInternalAgentSourceFailureMessage(
        parsed,
        'Same internal module/export error occurred again in this run — stopping retries. Fix BLAI source manually, then restart npm run electron:dev.'
      )
    } else {
      const repair = await attemptInternalAgentSelfRepair(parsed)
      for (const line of repair.logs) {
        emit('status', line)
      }
      userMessage = repair.userMessage
    }

    await push({ status: 'failed', error: userMessage.slice(0, 2000) }, 'failed')
    emit('status', userMessage.slice(0, 500))
    return {
      ok: false,
      runId: current.id,
      status: 'failed',
      summary: userMessage,
      changedFiles,
      commandsRun: current.commandsRun,
      attempts: current.attemptCount,
      confidence: current.confidence,
      diagnosticsRemaining: current.lastDiagnostics.length,
    }
  }

  async function finalizeCompletion(result: AgentResult): Promise<void> {
    const uniqChangedFiles = [...new Set(changedFiles)]
    if (result.status === 'paused') {
      await push({ changedFiles: uniqChangedFiles }, 'paused')
      return
    }
    const composer = useComposerStore.getState()

    const changedLinesByPath = new Map<string, number>()
    for (const p of current.patches) {
      if (!p.path || !p.diffLines?.length) continue
      const delta = p.diffLines.filter((l) => l.type !== 'context').length
      if (!delta) continue
      changedLinesByPath.set(p.path, (changedLinesByPath.get(p.path) ?? 0) + delta)
    }

    const completionSummary = buildRunCompletionSummary({
      runStatus: result.status,
      objective: baseObjective,
      changedFiles: uniqChangedFiles,
      commandsRun: current.commandsRun,
      diagnostics: current.lastDiagnostics,
      approvalMode,
      patchesApproved: composer.appliedPatchIds.length,
      patchesRejected: composer.rejectedPatchIds.length,
      patchesApplied: composer.appliedPatchIds.length,
      previewUpdated,
      devServerRunning: devServerStarted,
      changedLinesByPath: changedLinesByPath.size ? changedLinesByPath : undefined,
      technicalStatus: current.technicalStatus,
      taskVerification: current.taskVerification,
      shadowDomSummary: lastShadowSummary,
      shadowLayoutChanged: lastShadowLayoutChanged,
      selectedProviderOverride: current.selectedProviderOverride,
      resolvedProvider: current.resolvedProvider,
      resolvedModel: current.resolvedModel,
      routingReason: current.routingReason,
      notices: runNotices.length ? runNotices : undefined,
      acceptedWithWarnings: acceptedWithSoftWarnings,
    })

    await push({ completionSummary, changedFiles: uniqChangedFiles }, result.status)
    emitRunCompletionSummaryCard(completionSummary)
  }

  /** Gate “completed” on outcome verification — build passing is not enough. */
  let restoredBatchId: string | null = null
  async function rollbackLatestPostApplyCheckpoint(reason: string): Promise<boolean> {
    const latest = [...current.checkpoints]
      .reverse()
      .find((cp) => cp.label === 'post-apply' && cp.batchId)
    if (!latest?.batchId || latest.batchId === restoredBatchId) return false
    try {
      const restored = await restoreCheckpoint(project.id, latest)
      restoredBatchId = latest.batchId
      const reconciled = reconcileRunArtifactsAfterRollback(
        changedFiles,
        current.patches,
        restored
      )
      if (restored.length > 0) {
        changedFiles.splice(0, changedFiles.length, ...reconciled.changedFiles)

        await push({
          changedFiles: reconciled.changedFiles,
          patches: reconciled.patches,
          runGraph: appendRunGraphNode(current.runGraph, {
            kind: 'verify',
            label: 'Rollback applied',
            status: 'failed',
            detail: `${restored.length} file(s) restored after ${reason}`,
            meta: {
              reason,
              restoredFiles: restored.length,
              rolledBackPatchCount: reconciled.rolledBackPatchCount,
            },
          }),
        })
      }
      emitRollbackStep({
        reason,
        restoredFiles: restored.length,
        summary: latest.fileSnapshots.slice(0, 3).map((s) => s.path).join(', '),
      })
      emit('action', `Verification failed (${reason}) — rolled back ${restored.length} file(s)`
      )
      return true
    } catch (e) {
      emit('status', `Verification failed (${reason}) and rollback failed: ${e instanceof Error ? e.message : 'unknown error'}`
      )
      return false
    }
  }

  async function tryFinishRunAfterTechnicalSuccess(
    technical: RunTechnicalStatus
  ): Promise<'done' | 'retry' | 'terminal'> {
    const completionObjective = effectiveRoutingObjective(objective)
    const uniqFiles = [...new Set(changedFiles)]
    let requirements = current.requirements ?? []

    if (!technical.buildPassed || !technical.diagnosticsClear) {
      emit('status', formatGreenfieldOutcomeGateLog(
          false,
          !technical.buildPassed ? 'build_failed' : 'diagnostics_not_clear'
        )
      )
      await push({
        technicalStatus: technical,
        taskStatus: 'failed',
        status: 'failed_needs_user',
        error:
          'Build or TypeScript verification failed — fix errors before marking the run complete.',
      })
      return 'terminal'
    }

    if (!requirements.length && shouldUseGreenfieldOutcomeGate(completionObjective)) {
      requirements = extractTaskRequirements(completionObjective, domainCtx.profileId)
      if (requirements.length) {
        await push({ requirements, verifierProfileId: domainCtx.profileId })
      }
    }

    if (!requirements.length) {
      await push(
        {
          technicalStatus: technical,
          taskStatus: 'not_applicable',
          status: 'completed',
          completedAt: Date.now(),
          confidence: Math.min(98, current.confidence + 10),
        },
        'completed'
      )
      emitStatusStep('Build passed (no outcome checklist for this task)', { status: 'done' })
      emit('status', formatAgentCycleLog('complete', 'no_checklist'))
      return 'done'
    }

    emit('status', formatAgentCycleLog('observe', 'outcome_verification'))
    emitStatusStep('Verifying task outcome…', {
      status: 'running',
      tool: 'read_diagnostics',
    })

    await push({
      runGraph: graph({
        kind: 'verify',
        label: 'Shadow + outcome verification',
        status: 'running',
      }),
    })

    const fileContents = await loadVerificationFileContents(project.id, uniqFiles)

    const previewUrl = useDesktopStore.getState().previewUrl
    const shadow = await runUnifiedShadowVerification({
      projectId: project.id,
      runId: current.id,
    })
    const shadowNote = shadowNoteForStream(shadow)
    if (shadowNote) emit('status', shadowNote)
    if (!shadow.diff.skipped) {
      lastShadowSummary = shadow.diff.summary
      lastShadowLayoutChanged = shadow.diff.layoutChanged
    }

    const multiPreview = await inspectPreviewDomMulti({
      projectId: project.id,
      previewUrl: previewUrl || null,
      objective: baseObjective,
    })
    if (multiPreview.note) emit('status', multiPreview.note)
    const previewDom = shadow.after.ok
      ? shadow.after
      : multiPreview.base.ok
        ? multiPreview.base
        : await inspectPreviewDom({
            projectId: project.id,
            previewUrl: previewUrl || null,
          })

    if (
      uiRepairBaselineDomScore != null &&
      isCalculatorUiObjective(baseObjective)
    ) {
      const afterScore = scoreCalculatorDomSnapshot(previewDom)
      const domCmp = compareCalculatorDomVerification({
        beforeScore: uiRepairBaselineDomScore,
        afterScore,
        beforeSnapshot: uiRepairBaselineDomSnapshot,
        afterSnapshot: previewDom,
      })
      uiRepairBaselineDomScore = undefined
      uiRepairBaselineDomSnapshot = undefined
      if (!domCmp.accept) {
        const rolled = await rollbackLatestPostApplyCheckpoint(
          'calculator UI repair regression'
        )
        const msg =
          domCmp.reason ??
          'Calculator UI repair regressed — keeping previous working version'
        emit('status', rolled ? `${msg} (rolled back)` : msg
        )
        await push(
          {
            status: 'needs_ui_fix',
            error: msg,
            pendingApproval: undefined,
          },
          'needs_ui_fix'
        )
        return 'terminal'
      }
    }

    const taskVerification = verifyTaskOutcome({
      objective: completionObjective,
      projectId: project.id,
      changedFiles: uniqFiles,
      fileContents,
      technical,
      requirements,
      profileId: resolveVerifierProfileForObjective(
        completionObjective,
        current.verifierProfileId
      ),
      previewDom,
    })

    await push({
      technicalStatus: technical,
      taskStatus: taskVerification.taskStatus,
      taskVerification,
    })

    for (const c of taskVerification.checks.filter((x) => x.required && !x.passed)) {
      emit('status', `Requirement not met: ${c.label}${c.detail ? ` — ${c.detail}` : ''}`)
    }

    const useGreenfieldGate = shouldUseGreenfieldOutcomeGate(completionObjective)
    let outcomeDone = useGreenfieldGate
      ? isGreenfieldOutcomeSatisfied({
          runStartedAsGreenfield: true,
          technical,
          taskVerification,
          changedFilesCount: uniqFiles.length,
        })
      : isOutcomeVerificationSatisfied({
          taskStatus: taskVerification.taskStatus,
          buildPassed: technical.buildPassed,
        })
    const priorMissing = projectState?.lastVerification?.missingRequired ?? []
    if (
      priorMissing.length > 0 &&
      taskVerification.missingRequired.some((m) =>
        priorMissing.some((p) => p.includes(m) || m.includes(p))
      )
    ) {
      outcomeDone = false
      emit(
        'status',
        `Prior verification gaps remain: ${buildVerificationRegressionNote(projectState, taskVerification.missingRequired).trim()}`
      )
    }
    if (useGreenfieldGate) {
      emit('status', formatGreenfieldOutcomeGateLog(
          outcomeDone,
          outcomeDone ? undefined : taskVerification.missingRequired.slice(0, 2).join('; ')
        )
      )
    }
    // Protect a working app: if build + preview are both healthy and the only
    // unmet *required* checks are soft DOM/preview heuristics (ids prefixed with
    // "preview_"), accept the run as success-with-warnings instead of rolling
    // back working code. A rendered, building app is ground truth; strict DOM
    // keyword/layout heuristics are not reliable enough to fail it.
    const failingRequired = taskVerification.checks.filter(
      (c) => c.required && !c.passed
    )
    const onlySoftDomFailures =
      failingRequired.length > 0 &&
      failingRequired.every((c) => isSoftVerificationCheckId(c.id))
    const workingAppDespiteDomChecks =
      !outcomeDone &&
      technical.buildPassed &&
      technical.diagnosticsClear &&
      technical.previewRunning &&
      onlySoftDomFailures
    if (workingAppDespiteDomChecks) {
      acceptedWithSoftWarnings = true
      const labels = failingRequired.map((c) => c.label).join(', ')
      const note = `Build + preview healthy; soft DOM checks not satisfied: ${labels}`
      if (!runNotices.includes(note)) runNotices.push(note)
      emit(
        'status',
        `Working app verified via build + live preview — accepting despite strict DOM checks (${labels})`
      )
    }
    const outcomeStatus =
      outcomeDone || workingAppDespiteDomChecks ? 'done' : 'failed'

    let runGraphAfterOutcome = graph({
      kind: 'outcome',
      label: outcomeStatus === 'done' ? 'Outcome verified' : 'Outcome incomplete',
      status: outcomeStatus,
      detail: taskVerification.missingRequired.slice(0, 3).join('; ') || undefined,
      meta: { shadowSkipped: shadow.diff.skipped, layoutChanged: shadow.diff.layoutChanged },
    })
    runGraphAfterOutcome = appendRunGraphNode(runGraphAfterOutcome, {
      kind: 'verify',
      label: 'Verification complete',
      status: outcomeStatus,
    })
    await push({ runGraph: runGraphAfterOutcome })

    if (outcomeStatus === 'done') {
      if (
        !technical.buildPassed ||
        !technical.diagnosticsClear ||
        taskVerification.taskStatus === 'failed'
      ) {
        await push({
          technicalStatus: technical,
          taskStatus: taskVerification.taskStatus,
          taskVerification,
          status: 'verification_failed',
          error: 'Verification failed — cannot complete with build or requirement errors.',
        })
        return 'terminal'
      }
      if (domainCtx.runStartedAsGreenfield) {
        emit('status', formatCursorParityReport(greenfieldSuccessParityDimensions())
        )
      }
      const outcomeLabel =
        taskVerification.taskStatus === 'verifier_error'
          ? VERIFIER_ERROR_USER_MESSAGE
          : taskVerification.taskStatus === 'partial_pass_static_verification'
            ? 'Build passed — calculator markup/CSS verified statically (layout metrics unavailable)'
            : workingAppDespiteDomChecks
              ? 'App builds and preview renders — accepted with warnings'
              : 'Task requirements verified'
      emitStatusStep(outcomeLabel, { status: 'done' })
      await push(
        {
          status:
            taskVerification.taskStatus === 'verifier_error'
              ? 'completed_partial'
              : 'completed',
          completedAt: Date.now(),
          confidence: Math.min(98, current.confidence + 10),
        },
        taskVerification.taskStatus === 'verifier_error' ? 'completed_partial' : 'completed'
      )
      return 'done'
    }

    const canRetryOutcome =
      outcomeAttemptCount < outcomeAttemptCap &&
      callbacks.shouldContinue() &&
      current.status !== 'cancelled'

    const uniqForProgress = [...new Set(changedFiles)]
    progressTracker.record({
      diagnosticSignature: diagnosticsSignature(current.lastDiagnostics),
      fileFingerprint: await fingerprintProjectFiles(project.id, uniqForProgress),
      changedFileCount: uniqForProgress.length,
    })
    recordRunTelemetry(run.id, {
      outcomeRetries: outcomeAttemptCount,
      editAttempts: current.attemptCount,
      outcomeFailures: outcomeAttemptCount + 1,
    })

    const uiFixRetryEligible = shouldRetryUiFixNotNoProgress({
      taskStatus: taskVerification.taskStatus,
      buildPassed: technical.buildPassed,
    })
    const suppressNoProgressRollback = shouldSuppressNoProgressRollback({
      taskStatus: taskVerification.taskStatus,
      buildPassed: technical.buildPassed,
    })

    if (progressTracker.isStalled() && !suppressNoProgressRollback) {
      await rollbackLatestPostApplyCheckpoint('no progress')
      emit('status', NO_PROGRESS_USER_MESSAGE)
      await push(
        {
          status: 'failed_needs_user',
          error: NO_PROGRESS_USER_MESSAGE,
          pendingApproval: undefined,
        },
        'failed_needs_user'
      )
      return 'terminal'
    }

    if (canRetryOutcome) {
      const outcomeSig = `outcome:${taskVerification.taskStatus}:${taskVerification.missingRequired.slice(0, 4).join('|')}`
      const repeatedOutcomeStop = runGuard.evaluateRepeatedFailure(
        outcomeSig,
        lifecycleCtx(),
        'verification_failed'
      )
      if (repeatedOutcomeStop) {
        await rollbackLatestPostApplyCheckpoint('repeated outcome failure')
        await stopRunForLifecycle(repeatedOutcomeStop)
        return 'terminal'
      }

      const esc = advanceRunEditStrategy(editStrategy, baseObjective, {
        surgicalAttempts: outcomeAttemptCount,
      })
      editStrategy = esc.next
      recordRunTelemetry(run.id, { lastStrategy: strategyLabel(editStrategy) })

      if (esc.next === 'escalate') {
        await rollbackLatestPostApplyCheckpoint('outcome verification exhausted')
        emit('status', esc.message)
        await push(
          {
            status: 'failed_needs_user',
            error: 'Outcome verification failed after all edit strategies. Send a follow-up or edit manually.',
            pendingApproval: undefined,
          },
          'failed_needs_user'
        )
        return 'terminal'
      }

      const uiOnlyRepair = shouldRepairUiOnly({
        objective: baseObjective,
        taskStatus: taskVerification.taskStatus,
        buildPassed: technical.buildPassed,
        checks: taskVerification.checks,
        appContent:
          fileContents['src/App.tsx'] ??
          fileContents['src/app.tsx'] ??
          Object.entries(fileContents).find(([p]) => /app\.tsx$/i.test(p))?.[1],
      })
      if (uiFixRetryEligible && isCalculatorUiObjective(baseObjective)) {
        uiRepairBaselineDomScore = scoreCalculatorDomSnapshot(previewDom)
        uiRepairBaselineDomSnapshot = previewDom
      }

      outcomeAttemptCount += 1
      emit('action', esc.message)
      const retryLabel = uiFixRetryEligible
        ? `Build passed — UI verification failed (needs_ui_fix): ${taskVerification.missingRequired.slice(0, 5).join('; ')}`
        : `Outcome verification failed: ${taskVerification.missingRequired.slice(0, 5).join('; ')}`
      emit('retry', retryLabel)
      forceDeterministicTemplate = esc.preferDeterministicTemplate
      objective =
        (uiOnlyRepair && !isCalculatorUiObjective(baseObjective)
          ? buildUiOnlyRepairPrompt(baseObjective)
          : buildVerificationRetryPrompt(baseObjective, taskVerification, {
              appContent:
                fileContents['src/App.tsx'] ??
                fileContents['src/app.tsx'] ??
                Object.entries(fileContents).find(([p]) =>
                  /app\.tsx$/i.test(p)
                )?.[1],
            })) + esc.objectiveSuffix
      if (uiOnlyRepair) {
        editConstraints = parseEditConstraints(objective, { fileMap: projectFileMap })
      }
      current.taskMemory = appendMemoryNote(
        current.taskMemory,
        'rejectedFixes',
        `Outcome (${strategyLabel(editStrategy)}): ${taskVerification.missingRequired.slice(0, 4).join('; ')}`
      )
      await push({ status: 'retrying' }, 'retrying')
      skipNextAttemptIncrement = true
      return 'retry'
    }

    const mapped = taskStatusToRunStatus(taskVerification.taskStatus)
    const label =
      taskVerification.taskStatus === 'needs_ui_fix'
        ? `Needs UI Fix — ${taskVerification.missingRequired.slice(0, 4).join('; ')}`
        : mapped.status === 'completed_partial'
          ? 'Partial completion — requirements missing'
          : 'Verification failed — task requirements not met'
    emit('status', label)
    if (!suppressNoProgressRollback) {
      await rollbackLatestPostApplyCheckpoint('task requirements not met')
    }
    emitStatusStep(label, { status: 'failed' })
    await push(
      {
        status: mapped.status,
        completedAt: Date.now(),
        error: taskVerification.missingRequired.slice(0, 6).join('; '),
      },
      mapped.status
    )
    return 'terminal'
  }

  try {
    // —— PLANNING ——
    if (!callbacks.shouldContinue()) {
      const result = cancelledResult(current)
      await finalizeCompletion(result)
      return result
    }
    await push({ status: 'planning' }, 'planning')
    emit('status', formatDomainRoutingLogLine(domainCtx))
    for (const hint of formatGreenfieldRunHints({
      scaffoldMode: domainCtx.scaffoldMode,
      settings,
      tier: execBudget.tier,
    })) {
      emit('status', hint)
    }
    if (domainCtx.scaffoldMode && execBudget.tier === 'fast') {
      emit('status', `Recommended tier for greenfield: ${recommendPerformanceTierForScaffold(execBudget.tier)}`
      )
    }
    emit('thought', 'Understanding task and building plan…')

    const seeded = seedCurrentGoalIfEmpty(project, baseObjective)
    if (seeded) {
      project = seeded
      await useAppStore.getState().updateProject(seeded)
      emit('action', 'Saved first run task as project goal (edit in Project Profile)')
    }

    let catalog
    let projectFileMap
    let repoPath = ''
    let greenfieldChildProjectCwd: string | null = null
    try {
      const pre = await ensureProjectReadyForAgentRun({
        projectId: project.id,
        objective: baseObjective,
        allowEmptyIndex:
          domainCtx.scaffoldMode || isGreenfieldCreatePrompt(baseObjective),
        onLog: (line) => emit('status', line),
      })
      catalog = pre.catalog
      projectFileMap = pre.fileMap
      repoPath = pre.repoPath
      greenfieldChildProjectCwd = pre.greenfieldChildProjectCwd
      if (pre.rescanned) {
        emit('status', `Auto-indexed ${pre.indexedCount} source file(s) for this project`
        )
      }
      for (const w of pre.warnings) {
        emit('status', w)
      }
      emit('status', `File discovery: ${projectFileMap.existingPaths.size} on disk`
      )

      if (pre.greenfieldBootstrapped) {
        scaffoldJustCompleted = true
        scaffoldNpmInstallComplete = true
        emit('status', 'continuingAfterScaffoldScheduled=true')
        emit('status', 'continuingAfterScaffold=true')
        postScaffoldStageAt = Date.now()
        const handoff = await runPostScaffoldHandoff({
          projectId: project.id,
          objective: baseObjective,
          settings,
          scaffoldMeta: {
            scaffoldCreated: true,
            npmInstallComplete: true,
            indexRescanned: true,
          },
          skipRescan: true,
          repoPathHint: greenfieldChildProjectCwd ?? repoPath,
          onStatus: (msg) => {
            postScaffoldStageAt = Date.now()
            emit('status', msg)
          },
        })
        if (!handoff.ok || !handoff.refreshed || !handoff.greenfieldPlan) {
          throw new GreenfieldScaffoldError(
            handoff.message ?? 'Post-scaffold handoff failed',
            'scaffold_continuation_failed',
            handoff.suggestedAction ??
              'Check folder link and Settings → Rescan index, then retry.'
          )
        }
        greenfieldPlannerPlan = applyGreenfieldPlanFileExpansion(
          handoff.greenfieldPlan,
          baseObjective,
          (line) => emit('status', line)
        )
        catalog = handoff.refreshed.catalog
        projectFileMap = handoff.refreshed.fileMap
        repoPath = pre.repoPath
        postScaffoldWatchdogActive = true
        postScaffoldPlanningWatchdog.touch()
      }

      const childRelForState = greenfieldChildProjectCwd
        ? getGreenfieldChildProjectRelDir(baseObjective)
        : null
      const fileMapForGreenfieldState = childRelForState
        ? filterFileMapToChildProject(projectFileMap, childRelForState)
        : projectFileMap
      const greenfieldState = resolveGreenfieldWorkspaceState(
        baseObjective,
        fileMapForGreenfieldState,
        {
          hasPackageJson: fileMapForGreenfieldState.existingPaths.has('package.json'),
        }
      )
      emit('status', formatGreenfieldDetectionLog(greenfieldState, {
          scaffoldMode: domainCtx.scaffoldMode,
          planningMode: domainCtx.scaffoldMode ? 'create_new' : undefined,
        })
      )

      const autoScaffold =
        repoPath && shouldAutoScaffoldWorkspace(baseObjective, greenfieldState)

      if (autoScaffold) {
        emit('status', 'Greenfield: auto-scaffolding Vite + React + TypeScript…')
        const isolateChild = shouldIsolateGreenfieldInChildProject(
          repoPath,
          baseObjective
        )
        const childRelDir = isolateChild
          ? getGreenfieldChildProjectRelDir(baseObjective)
          : undefined
        const scaffold = await ensureGenericWorkspaceScaffold({
          projectId: project.id,
          repoPath: greenfieldChildProjectCwd ?? repoPath,
          fileMap: projectFileMap,
          scaffoldFileMap: childRelDir
            ? filterFileMapToChildProject(projectFileMap, childRelDir)
            : undefined,
          productIntent: domainCtx.productIntent,
          objective: baseObjective,
          template: genericBlueprint?.stackTemplate,
          requireNpmInstall: isGreenfieldCreatePrompt(baseObjective),
          preserveLinkedRepoPath: isolateChild,
          onStatus: (msg) => emit('status', msg),
        })
        emit('status', scaffold.logLine)
        if (scaffold.error && !scaffold.scaffolded) {
          throw new GreenfieldScaffoldError(
            scaffold.error,
            'scaffold_failed',
            'Check folder permissions and disk space, then retry.'
          )
        }
        if (scaffold.error && scaffold.scaffolded) {
          throw new GreenfieldScaffoldError(
            scaffold.error,
            scaffold.npmInstallComplete ? 'rescan_failed' : 'npm_install_failed',
            scaffold.npmInstallComplete
              ? 'Settings → Rescan index, then retry.'
              : 'Run npm install in the linked folder, then retry.'
          )
        }
        if (scaffold.scaffolded) {
          scaffoldJustCompleted = true
          scaffoldNpmInstallComplete = scaffold.npmInstallComplete
          emit('status', 'continuingAfterScaffoldScheduled=true')
          emit('status', 'continuingAfterScaffold=true')
          postScaffoldStageAt = Date.now()
          const handoff = await runPostScaffoldHandoff({
            projectId: project.id,
            objective: baseObjective,
            settings,
            scaffoldMeta: {
              scaffoldCreated: true,
              npmInstallComplete: scaffold.npmInstallComplete,
              indexRescanned: scaffold.indexRescanned,
            },
            skipRescan: scaffold.indexRescanned,
            repoPathHint: greenfieldChildProjectCwd ?? repoPath,
            onStatus: (msg) => {
              postScaffoldStageAt = Date.now()
              emit('status', msg)
            },
          })
          if (!handoff.ok || !handoff.refreshed || !handoff.greenfieldPlan) {
            throw new GreenfieldScaffoldError(
              handoff.message ?? 'Post-scaffold handoff failed',
              'scaffold_continuation_failed',
              handoff.suggestedAction ??
                'Check folder link and Settings → Rescan index, then retry.'
            )
          }
          greenfieldPlannerPlan = applyGreenfieldPlanFileExpansion(
            handoff.greenfieldPlan,
            baseObjective,
            (line) => emit('status', line)
          )
          catalog = handoff.refreshed.catalog
          projectFileMap = handoff.refreshed.fileMap
          repoPath = pre.repoPath
          postScaffoldWatchdogActive = true
          postScaffoldPlanningWatchdog.touch()
        } else if (
          isGreenfieldCreatePrompt(baseObjective) &&
          greenfieldState.missingProjectScaffold
        ) {
          throw new GreenfieldScaffoldError(
            'Greenfield scaffold did not run — linked folder still has no project files.',
            'scaffold_failed',
            'Link an empty folder and retry, or run Rescan index after creating files manually.'
          )
        }
      }
    } catch (e) {
      if (e instanceof AgentStageTimeoutError) {
        const code =
          e.code === 'post_scaffold_handoff_timeout'
            ? 'post_scaffold_handoff_timeout'
            : e.code === 'planning_timeout'
              ? 'scaffold_continuation_failed'
              : 'scaffold_continuation_failed'
        throw new GreenfieldScaffoldError(
          e.message,
          code,
          'Retry the agent run or check Settings → Rescan index.'
        )
      }
      if (e instanceof AgentRunPreflightError || e instanceof GreenfieldScaffoldError) {
        const suggested =
          e instanceof AgentRunPreflightError
            ? e.suggestedAction
            : e.suggestedAction
        const msg = `${e.message}\n\nNext: ${suggested}`
        await push({ status: 'failed', error: msg }, 'failed')
        emit('status', msg)
        const result: AgentResult = {
          ok: false,
          runId: current.id,
          status: 'failed',
          summary: e.message,
          changedFiles: [],
          commandsRun: current.commandsRun,
          attempts: current.attemptCount,
          confidence: current.confidence,
          diagnosticsRemaining: 0,
        }
        await finalizeCompletion(result)
        return result
      }
      throw e
    }

    if (domainCtx.scaffoldMode && domainCtx.appIntent === 'generic_react_app') {
      objective = `${objective}\n\n${buildGenericProductPlanPromptBlock(
        baseObjective,
        domainCtx.productIntent,
        { existingPaths: projectFileMap.existingPaths }
      )}`
    } else if (domainCtx.scaffoldMode && domainCtx.appIntent === 'counter') {
      objective = `${objective}\n\nPOST-SCAFFOLD COUNTER: Edit src/App.tsx and src/index.css. Use classes counter-shell, counter-display, counter-actions, counter-btn. Dark theme, mobile-friendly. No calc-* classes.`
    }

    const planningContext = buildAgentRunContextBlock({
      project,
      objective: baseObjective,
      preEditScanSummary: `Indexed ${catalog.entries.length} files — scanning structure before plan.`,
    })
    objective = `${objective.split('\n\n## AGENT RUN CONTEXT')[0]}\n\n${planningContext}`
    const userScoped = parseUserAllowedPathsFromTask(objective)
    const userResolved = userScoped ? resolveUserScopedPaths(userScoped, catalog) : null
    if (userResolved?.length) {
      emit('action', `Editing: ${userResolved.join(', ')}`
      )
      objective = `${objective}\n${buildUserFileScopePromptNote(userResolved)}`
    }

    let errorFixTarget: ErrorFixTarget | undefined
    let errorFixBatchTargets: ErrorFixTarget[] | undefined
    if (isErrorFix) {
      const wsDiags = useWorkspaceStore.getState().diagnostics
      const mergedForPlan = mergeDiagnosticsForRepair(
        wsDiags.map((d) => ({
          id: d.id,
          severity: d.severity,
          message: d.message,
          source: 'build' as const,
          raw: d.message,
          file: d.filePath,
          line: d.line,
        })),
        projectState.lastDiagnostics
      )
      const planRepairContents: Record<string, string> = {}
      for (const d of mergedForPlan) {
        if (d.file) {
          const body = await loadFileContentFromIndex(project.id, d.file)
          if (body != null) planRepairContents[d.file] = body
        }
      }
      const planBatch =
        mergedForPlan.length > 0
          ? buildErrorFixBatch({
              diagnostics: mergedForPlan,
              fileContents: planRepairContents,
            })
          : null
      if (planBatch && planBatch.targets.length > 0) {
        errorFixBatchTargets = planBatch.targets
        errorFixTarget = planBatch.primaryTarget
        emit(
          'action',
          `Error fix batch (plan): ${planBatch.targets.map((t) => t.filePath).join(', ')}`
        )
      } else {
        const latest = wsDiags.find((d) => d.severity === 'error')
        if (latest?.filePath) {
          errorFixTarget = { filePath: latest.filePath, line: latest.line }
          emit('action', `Error fix target: ${latest.filePath}${latest.line ? `:${latest.line}` : ''}`)
        }
      }
    }

    const useDeterministicPostScaffoldPlan =
      !isErrorFix &&
      shouldUsePostScaffoldDeterministicPlan({
        objective: baseObjective,
        scaffoldJustCompleted,
        domainCtx,
      })

    let plan: Awaited<ReturnType<typeof generateAgentPlan>>

    if (useDeterministicPostScaffoldPlan) {
      emit('status', 'Rebuilding plan from scaffolded workspace (deterministic)…')
      plan = buildPostScaffoldAgentPlan(baseObjective, domainCtx, projectFileMap)
      if (!greenfieldPlannerPlan) {
        const { planGreenfieldAppHeuristic, formatGreenfieldPlanLog } = await import(
          '@/lib/agent/greenfield-planner'
        )
        greenfieldPlannerPlan = planGreenfieldAppHeuristic(baseObjective, {
          existingPaths: projectFileMap.existingPaths,
          onLog: (line) => emit('status', line),
        })
        emit('status', formatGreenfieldPlanLog(greenfieldPlannerPlan))
      }
      emit('status', POST_SCAFFOLD_PLAN_REBUILT_LOG)
      runGuard.noteMeaningfulProgress('plan_ready', 'post_scaffold_deterministic_plan')
      emit('action', `Plan ready: ${plan.summary.slice(0, 120)}`)
      const editList = plan.fileClassification?.editExistingFiles ?? []
      if (editList.length) {
        emit('status', `Plan edit: ${editList.map((p) => p.split('/').pop()).join(', ')}`
        )
      }
      const createList = plan.fileClassification?.createNewFiles ?? []
      if (createList.length) {
        emit('status', `Plan create: ${createList.map((p) => p.split('/').pop()).join(', ')}`
        )
      }
    } else {
      let planningLifecycleStop: RunStopDecision | null = null
      const planningLifecycleTick = setInterval(() => {
        runGuard.setPhase('planning', 'planning')
        const stop = runGuard.evaluate(lifecycleCtx())
        if (stop) planningLifecycleStop = stop
      }, 3000)

      const planningHeartbeat = setInterval(() => {
        void push({
          streamLog: [
            {
              id: generateId(),
              type: 'status',
              message: 'Planning implementation (model)…',
              ts: Date.now(),
            },
          ],
        })
      }, 25_000)

      try {
        assertPostScaffoldNotTimedOut()
        postScaffoldStageAt = Date.now()
        plan = await generateAgentPlan(
          settings,
          project,
          objective,
          isErrorFix,
          errorFixTarget,
          projectFileMap,
          {
            errorFixTargets: errorFixBatchTargets,
            onPlanningLog: (line) => emit('status', line),
            reuseGreenfieldPlan: greenfieldPlannerPlan,
            onDeterministicFallback: (gf) => {
              greenfieldPlannerPlan = gf
            },
            onPlannerParseDiagnostics: (d) => {
              useAgentRunStore.getState().setPlannerParseDiagnostics(d)
            },
            clearPlannerParseDiagnostics: () => {
              useAgentRunStore.getState().clearPlannerParseDiagnostics()
            },
            scaffoldMode: domainCtx.scaffoldMode,
            onPlanDiscoveryDiagnostics: (d) => {
              if (d.filesDiscovered.length) {
                emit('status', `Files on disk: ${d.filesDiscovered.length}`
                )
              }
              if (d.filesToEdit?.length) {
                emit('status', `Plan edit: ${d.filesToEdit.map((p) => p.split('/').pop()).join(', ')}`
                )
              }
              if (d.filesToCreate?.length) {
                emit('status', `Plan create: ${d.filesToCreate.map((p) => p.split('/').pop()).join(', ')}`
                )
              }
              if (d.plannerReferencesBlocked.length) {
                emit('status', `Planner blocked ${d.plannerReferencesBlocked.length} invalid path(s): ${d.plannerReferencesBlocked.map((b) => b.path).join(', ')}`
                )
              }
            },
          }
        )
      } finally {
        clearInterval(planningHeartbeat)
        clearInterval(planningLifecycleTick)
      }

      if (planningLifecycleStop) {
        if (agentPlanHasGenerationTargets(plan)) {
          emit(
            'status',
            'planningWatchdogRecovered=true reason=plan_ready_after_timeout_fallback'
          )
          runGuard.noteMeaningfulProgress('plan_ready', 'planning_watchdog_recovered')
          planningLifecycleStop = null
        } else {
          const planningStopResult = await stopRunForLifecycle(planningLifecycleStop)
          await finalizeCompletion(planningStopResult)
          return planningStopResult
        }
      }
    }

    runGuard.setPhase('generation', 'reading_files')
    runGuard.noteMeaningfulProgress('plan_ready', 'agent_plan_persisted')

    postScaffoldWatchdogActive = false
    postScaffoldPlanningWatchdog.stop()
    assertPostScaffoldNotTimedOut()

    if (scaffoldJustCompleted && (plan.filesLikelyChanged?.length ?? 0) === 0) {
      throw new GreenfieldScaffoldError(
        SCAFFOLD_WITHOUT_GENERATION_MSG,
        'scaffold_failed',
        'Retry the agent run or check run logs for planning errors.'
      )
    }

    await persistPlan(sessionId, plan)
    emit('status', POST_SCAFFOLD_GENERATION_STARTED_LOG)
    emit('status', LOG_GENERATION_STARTED)

    let runCreatedFilePaths: string[] = []
    const createPaths = getPlanCreatePaths(plan)
    if (createPaths.length > 0) {
      const created = await ensurePlanScheduledFilesCreated(project.id, plan)
      runCreatedFilePaths = created.created
      for (const p of created.created) {
        projectFileMap.existingPaths.add(p)
      }
      if (created.created.length) {
        emit('status', `Created ${created.created.length} new file(s): ${created.created.map((p) => p.split('/').pop()).join(', ')}`
        )
      }
      if (created.errors.length) {
        emit('status', `Could not create: ${created.errors.map((e) => e.path).join(', ')}`
        )
      }
    }

    await push({ status: 'reading_files' }, 'reading_files')
    emit('action', `Inspecting ${plan.filesLikelyChanged.length} file(s)…`)

    emit('action', `Execution budget: ${execBudget.runLabel}`)

    const preEditScan = await runPreEditScan({
      projectId: project.id,
      plan,
      catalog,
      fileMap: projectFileMap,
      log: (msg) => {
        emit('action', msg)
        emitStatusStep(msg, { status: 'running', tool: 'read_file' })
      },
    })
    const agentContextBlock = mergePreEditIntoContext(
      { project, objective: baseObjective, plan },
      preEditScan
    )

    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i]
      emitStatusStep(`Step ${i + 1}/${plan.steps.length}: ${step.title}`, {
        status: i === 0 ? 'running' : 'done',
        tool: 'read_file',
        why: step.description.slice(0, 220),
      })
    }

    const wsNotes = useWorkspaceStore.getState().memoryNotes
    const taskMemory = createEmptyTaskMemory()
    for (const n of wsNotes.slice(-5)) {
      appendMemoryNote(taskMemory, 'userPreferences', n)
    }

    const primaryFiles = plan.filesLikelyChanged.map((f) => f.path)
    const related = primaryFiles[0]
      ? await getRelatedFilesForPath(project.id, primaryFiles[0], AGENT_RELATED_TRACE_LIMIT)
      : []
    const relatedFiles = [
      ...new Set([...primaryFiles, ...related.map((r) => r.path)]),
    ].slice(0, AGENT_MAX_RELATED_FILES)

    const executionPlan = buildExecutionPlanFromAgentPlan(plan, [])
    await push({
      plan,
      executionPlan,
      relatedFiles,
      taskMemory,
      confidence: Math.min(85, 50 + plan.filesLikelyChanged.length * 5),
      currentStepIndex: 0,
      runGraph: graph({
        kind: 'plan',
        label: 'Plan ready',
        status: 'done',
        detail: plan.summary.slice(0, 160),
      }),
    })

    emit('action', `Plan ready: ${plan.summary.slice(0, 120)}`)
    emit('status', formatAgentCycleLog('plan', 'agent_plan_ready'))

    const verifierProfileId = domainCtx.profileId
    // The generic outcome checklist (layout-changed / no-placeholder / min-content DOM
    // gates) is meant for greenfield builds and broad UI rebuilds. Surgical fixes and
    // iterative enhancements only asked to change specific behavior, so enforcing
    // "layout materially changed" against them fails working code. Scope it to the
    // request: only greenfield/broad-rebuild runs carry the full checklist.
    let enforceOutcomeChecklist = shouldEnforceFullOutcomeChecklist({
      objective,
      domainCtx,
    })
    let requirements = enforceOutcomeChecklist
      ? extractTaskRequirements(baseObjective, verifierProfileId)
      : []
    if (requirements.length) {
      emit('action', `Outcome checklist: ${requirements.length} requirement(s) (${verifierProfileId})`
      )
      await push({ requirements, verifierProfileId })
    } else if (!enforceOutcomeChecklist) {
      emit(
        'status',
        'outcome_checklist=scoped_to_request reason=surgical_or_enhancement_edit'
      )
    }

    const preLoopLifecycle = await checkRunLifecycleOrNull()
    if (preLoopLifecycle) {
      await finalizeCompletion(preLoopLifecycle)
      return preLoopLifecycle
    }

    // —— MAIN LOOP ——
    while (
      current.attemptCount < maxAttempts &&
      callbacks.shouldContinue() &&
      current.status !== 'completed' &&
      current.status !== 'completed_partial' &&
      current.status !== 'verification_failed' &&
      current.status !== 'failed' &&
      current.status !== 'failed_needs_user' &&
      current.status !== 'cancelled'
    ) {
      const lifecycleStop = await checkRunLifecycleOrNull()
      if (lifecycleStop) {
        await finalizeCompletion(lifecycleStop)
        return lifecycleStop
      }

      await waitWhilePaused(callbacks.isPaused, () => {
        void push({ status: 'paused' }, 'paused')
      }, () => {
        emit('status', 'Run paused at safe checkpoint.')
      })
      if (!callbacks.shouldContinue()) break

      if (!skipNextAttemptIncrement) {
        current.attemptCount += 1
      }
      skipNextAttemptIncrement = false

      const followUps = useAgentRunStore.getState().drainFollowUps()
      if (followUps.length) {
        const block = followUps.map((msg: string) => `- ${msg}`).join('\n')
        objective = `${objective.split('\n\nUser follow-up:')[0]}\n\nUser follow-up:\n${block}`
        domainCtx = resolveDomainRunContextWithState(objective, projectState, domainCtx)
        editConstraints = resolveConstraintsWithProjectState(objective, projectState, {
          fileMap: projectFileMap,
        })
        projectState = touchProjectStateRouting(projectState, objective)
        enforceOutcomeChecklist = shouldEnforceFullOutcomeChecklist({
          objective,
          domainCtx,
        })
        if (enforceOutcomeChecklist) {
          requirements = extractTaskRequirements(
            effectiveRoutingObjective(objective),
            domainCtx.profileId
          )
          if (requirements.length) {
            await push({ requirements, verifierProfileId: domainCtx.profileId })
          }
        } else {
          requirements = []
        }
        isErrorFix = false
        emitStatusStep('Continuing with your follow-up…', { status: 'running', tool: 'done' })
        emit('status', formatDomainRoutingLogLine(domainCtx))
        for (const m of followUps) {
          emit('action', `Follow-up: ${m.slice(0, 120)}`)
        }
      }

      const cloudMemory =
        current.resolvedProvider != null && current.resolvedProvider !== 'ollama'
      objective = `${objective.split('\n\nRUN MEMORY')[0]}${buildRunMemoryPrompt(current, undefined, {
        cloudRetry: cloudMemory && current.retryHistory.length > 0,
      })}`

      // EDITING
      await push({ status: 'editing' }, 'editing')
      emit('status', formatAgentCycleLog('execute', 'tool_loop'))
      if (
        scaffoldJustCompleted &&
        domainCtx.broadUiDirectGeneration &&
        !isErrorFix
      ) {
        emit('status', POST_SCAFFOLD_BROAD_GENERATION_LOG)
      }
      emitStatusStep('Planning edits…', { status: 'running', tool: 'grep' })

      let editTargetingNote = ''
      if (!isErrorFix && !isEffectiveGreenfieldCreate(objective)) {
        const candidates = await resolveFollowUpEditCandidates({
          projectId: project.id,
          objective,
          settings,
          fileMap: projectFileMap,
          projectState,
        })
        editTargetingNote = buildEditTargetingPromptNote(candidates)
      }

      await createPrePatchCheckpoint(
        current.id,
        sessionId,
        project.id,
        relatedFiles
      )

      let patches = current.patches
      let alreadyAppliedInLoop = false
      let toolResult: Awaited<ReturnType<typeof runToolLoop>> | null = null
      try {
        await ensureShadowBaseline({ projectId: project.id, runId: current.id })
        const memoryPrompt = buildRunMemoryPrompt(current, undefined, {
          cloudRetry:
            current.resolvedProvider != null &&
            current.resolvedProvider !== 'ollama' &&
            current.retryHistory.length > 0,
        })
        const loopObjective =
          objective +
          buildConstraintPromptBlock(editConstraints) +
          editTargetingNote
        toolResult = await runToolLoop({
          project,
          settings,
          sessionId,
          objective: loopObjective,
          plan,
          approvalMode,
          memoryPrompt,
          agentContextBlock,
          fileMap: projectFileMap,
          runCreatedFilePaths,
          errorFixTarget,
          errorFixTargets: errorFixBatchTargets,
          isErrorFix,
          forceDeterministicTemplate,
          scaffoldMode: domainCtx.scaffoldMode,
          runStartedAsGreenfield:
            domainCtx.runStartedAsGreenfield && isEffectiveGreenfieldCreate(objective),
          constraintPolicy: editConstraints,
          editTargetingNote,
          greenfieldPlan: greenfieldPlannerPlan,
          repoPath,
          greenfieldChildProjectCwd,
          productBlueprintPaths: (() => {
            const fromAgentPlan = sortBroadUiGenerationOrder([
              ...getPlanCreatePaths(plan),
              ...(plan.fileClassification?.editExistingFiles ?? []),
            ])
            const rawPaths = resolveGreenfieldGenerationFilePaths({
              greenfieldPlan: greenfieldPlannerPlan,
              productBlueprintPaths:
                fromAgentPlan.length > 0
                  ? fromAgentPlan
                  : genericBlueprint?.broadUiDirectPaths,
              objective: baseObjective,
            })
            return rawPaths.length
              ? rewriteGreenfieldPathsForChildProject(
                  rawPaths,
                  repoPath,
                  baseObjective
                )
              : rawPaths
          })(),
          callbacks: {
            shouldContinue: callbacks.shouldContinue,
            onStream: (type, message) => emit(type, message),
            onToolStep: (step) => useComposerStore.getState().pushToolStep(step),
          },
        })

        patches = toolResult.patches
        if (toolResult.warnings?.length) {
          for (const w of toolResult.warnings) {
            if (w && !runNotices.includes(w)) runNotices.push(w)
          }
        }
        alreadyAppliedInLoop =
          toolResult.appliedPaths.length > 0 &&
          patches.length > 0 &&
          patches.every((p) => toolResult!.appliedPaths.includes(p.path))
        if (alreadyAppliedInLoop) {
          changedFiles.push(...toolResult.appliedPaths)
          bumpPreviewAfterEdits(project.id)
          emitStatusStep('Preview updated', { status: 'done', tool: 'done' })
          useComposerStore.getState().markPatchesApplied(patches.map((p) => p.id))
          for (const p of patches) {
            useComposerStore.getState().revealPatch(p.id)
            void openEditedFileInEditor(project.id, p.path)
          }
        }

        if (toolResult.progressionStalled) {
          const stallMsg =
            toolResult.progressionStallMessage ??
            'Tool loop stalled on repeated read_file — replan with edit_file next'
          emit('status', stallMsg)
          await push(
            {
              status: 'retrying',
              error: stallMsg,
            },
            'retrying'
          )
        }

        if (toolResult.partialApplied && toolResult.patches.length > 0) {
          const partialMsg =
            toolResult.partialAppliedReason ??
            'Broad UI direct generation partially applied'
          emit('status', partialMsg.slice(0, 240))
          if (
            toolResult.appliedPaths.length > 0 &&
            toolResult.patches.every((p) => toolResult!.appliedPaths.includes(p.path))
          ) {
            changedFiles.push(...toolResult.appliedPaths)
            bumpPreviewAfterEdits(project.id)
            emitStatusStep('Preview updated (partial)', { status: 'done', tool: 'done' })
            useComposerStore.getState().markPatchesApplied(patches.map((p) => p.id))
            for (const p of patches) {
              useComposerStore.getState().revealPatch(p.id)
              void openEditedFileInEditor(project.id, p.path)
            }
          }
          await push(
            { status: 'partial_applied', error: partialMsg.slice(0, 500) },
            'partial_applied'
          )
          const result: AgentResult = {
            ok: false,
            runId: current.id,
            status: 'partial_applied',
            summary: partialMsg,
            changedFiles: [...new Set([...changedFiles, ...toolResult.appliedPaths])],
            commandsRun: current.commandsRun,
            attempts: current.attemptCount,
            confidence: current.confidence,
            diagnosticsRemaining: current.lastDiagnostics.length,
          }
          await finalizeCompletion(result)
          return result
        }

        if (toolResult.failedNoFullContent || toolResult.failedNoEdits) {
          const terminalStatus = toolResult.failedNoFullContent
            ? 'failed_no_full_content'
            : 'failed_no_edits'
          const msg = [
            toolResult.failedNoFullContentReason ??
              toolResult.failedNoEditsReason ??
              FAILED_NO_EDITS_REASON,
            toolResult.suggestedRecoveryAction ?? FAILED_NO_EDITS_SUGGESTION,
          ].join(' ')
          emit('status', msg.slice(0, 240))
          await push({ status: terminalStatus, error: msg.slice(0, 500) }, terminalStatus)
          const result: AgentResult = {
            ok: false,
            runId: current.id,
            status: terminalStatus,
            summary: msg,
            changedFiles,
            commandsRun: current.commandsRun,
            attempts: current.attemptCount,
            confidence: current.confidence,
            diagnosticsRemaining: current.lastDiagnostics.length,
          }
          await finalizeCompletion(result)
          return result
        }

        if (toolResult.parseStopped) {
          const msg =
            toolResult.parseStopMessage ??
            'Model failed to return valid tool JSON'
          const status = toolResult.failedNoFullContent
            ? 'failed_no_full_content'
            : toolResult.failedNoEdits
              ? 'failed_no_edits'
              : 'failed_needs_user'
          emit('status', msg.slice(0, 200))
          await push(
            {
              status,
              error: msg.slice(0, 500),
            },
            status
          )
          if (status === 'failed_no_edits' || status === 'failed_no_full_content') {
            const result: AgentResult = {
              ok: false,
              runId: current.id,
              status,
              summary: msg,
              changedFiles,
              commandsRun: current.commandsRun,
              attempts: current.attemptCount,
              confidence: current.confidence,
              diagnosticsRemaining: current.lastDiagnostics.length,
            }
            await finalizeCompletion(result)
            return result
          }
          break
        }

        if (toolResult.escalatedPaths?.length && !blockFullRegeneration) {
          repairStrategyLevel = 'full_regeneration'
          const msg =
            toolResult.escalationMessage ??
            `Edit validation failed on: ${toolResult.escalatedPaths.join(', ')}`
          emit('status', msg.slice(0, 200))
          await push(
            {
              status: 'failed_needs_user',
              error: `${msg.slice(0, 200)} — fix manually or send a follow-up.`,
              pendingApproval: undefined,
              patches: [],
            },
            'failed_needs_user'
          )
          break
        }

        if (!patches.length && toolResult.steps > 0) {
          emit('status', 'No edits reached disk — template or edit_file did not produce applied patches'
          )
        }

        const suggested = mergeSuggestedCommands(
          toolResult.suggestedCommands ?? [],
          plan,
          patches
        )
        if (patches.length) {
          await persistPatches(sessionId, patches, suggested)
        }

        const avgConf =
          patches.length > 0
            ? patches.reduce((s, p) => s + (p.confidence?.score ?? 60), 0) /
              patches.length
            : Math.min(90, current.confidence + 5)

        const appliedPaths = patches.map((p) => p.path)
        await push({
          patches,
          confidence: Math.round(avgConf),
          appliedEdits: [...new Set([...current.appliedEdits, ...appliedPaths])],
        })
        emit('edit', toolResult.steps > 0
            ? `${toolResult.steps} step(s), ${patches.length} patch(es)`
            : `Generated ${patches.length} patch(es)`
        )
      } catch (e) {
        if (e instanceof RunPausedForLaterError) throw e
        if (e instanceof OpenRouterModelUnavailableError) throw e
        const internalFailure = await failForInternalAgentSourceError(e)
        if (internalFailure) {
          await finalizeCompletion(internalFailure)
          return internalFailure
        }
        const msg =
          e instanceof PatchGenerationError ? e.message : e instanceof Error ? e.message : 'Patch failed'
        emit('retry', msg)
        current.retryHistory = recordRetry(
          current.retryHistory,
          current.attemptCount,
          msg,
          current.lastDiagnostics
        )
        if (shouldAskUser(current.confidence, threshold, current.attemptCount, maxAttempts)) {
          const approved = await gateOnUserApproval(
            callbacks,
            push,
            'retry',
            `Confidence ${current.confidence}% — retry after patch failure?`,
            { error: msg }
          )
          if (!approved) break
          await push({ pendingApproval: undefined, status: 'retrying' }, 'retrying')
          continue
        }
        await push({ status: 'retrying' }, 'retrying')
        continue
      }

      if (!patches.length && !alreadyAppliedInLoop) {
        const hadToolSteps = toolResult?.steps > 0
        if (
          shouldSkipBuildForBroadUiNoEdits({
            objective: baseObjective,
            changedFilesCount: changedFiles.length,
            isErrorFix,
          })
        ) {
          const msg = `${FAILED_NO_EDITS_REASON}. ${FAILED_NO_EDITS_SUGGESTION}`
          emit('status', msg)
          await push({ status: 'failed_no_edits', error: msg.slice(0, 500) }, 'failed_no_edits')
          const result: AgentResult = {
            ok: false,
            runId: current.id,
            status: 'failed_no_edits',
            summary: msg,
            changedFiles,
            commandsRun: current.commandsRun,
            attempts: current.attemptCount,
            confidence: current.confidence,
            diagnosticsRemaining: current.lastDiagnostics.length,
          }
          await finalizeCompletion(result)
          return result
        }
        if (!hadToolSteps) {
          await push({ status: 'completed', completedAt: Date.now() }, 'completed')
          break
        }
        emit('status', 'No file edits — verifying project state…')
      }

      const editPaths = [...new Set(patches.map((p) => p.path))]
      emit('edit', `Editing: ${editPaths.join(', ')}`)

      const avgConf =
        patches.reduce((s, p) => s + (p.confidence?.score ?? 60), 0) /
        Math.max(patches.length, 1)
      const minScore = Math.min(...patches.map((p) => p.confidence?.score ?? 60))

      const validation = validatePatchBatch(patches, {
        objective: baseObjective,
        editStrategy: inferEditStrategyFromPatches(patches),
      })
      if (validation.rejected.length) {
        emit('action', `Skipped ${validation.rejected.length} invalid patch(es) before apply`
        )
        patches = validation.valid
        if (!patches.length) {
          emit('retry', 'All patches failed validation — retrying')
          await push({ status: 'retrying' }, 'retrying')
          continue
        }
      }

      if (shouldPauseForLowConfidence(approvalMode, avgConf, minScore)) {
        await persistPatches(sessionId, patches, mergeSuggestedCommands([], plan, patches))
        const approved = await gateOnUserApproval(
          callbacks,
          push,
          'low_confidence',
          `Confidence ${Math.round(avgConf)}% — approve to apply ${patches.length} file(s)`,
          { patches }
        )
        if (!approved) break
        await push({ pendingApproval: undefined })
      }

      if (approvalMode === 'review_first') {
        await persistPatches(sessionId, patches, mergeSuggestedCommands([], plan, patches))
        emit('status', 'Waiting for you to approve patches…')
        const approved = await gateOnUserApproval(
          callbacks,
          push,
          'apply_patches',
          `Review ${patches.length} file(s) — approve in the review bar to continue`,
          { patches }
        )
        if (!approved) {
          const result: AgentResult = {
            ok: false,
            runId: current.id,
            status: 'cancelled',
            summary: 'Patches not approved',
            changedFiles,
            commandsRun: current.commandsRun,
            attempts: current.attemptCount,
            confidence: current.confidence,
            diagnosticsRemaining: current.lastDiagnostics.length,
          }
          await finalizeCompletion(result)
          return result
        }
        await push({ pendingApproval: undefined, patches: [], status: 'applying' }, 'applying')
        const { useComposerStore } = await import('@/store/useComposerStore')
        const appliedIds = useComposerStore.getState().appliedPatchIds
        const userMarkedApplied = patches.every((p) => appliedIds.includes(p.id))
        const allOnDisk =
          userMarkedApplied &&
          (await Promise.all(patches.map((p) => patchContentMatchesDisk(project.id, p)))).every(
            Boolean
          )
        if (allOnDisk) {
          emit('action', 'Patches already applied from review — continuing verification')
          changedFiles.push(...patches.map((p) => p.path))
        } else {
          emit('action', 'Applying patches to repository…')
          try {
            const { batchId, changedPaths } = await applyPatchesToRepo(
              project.id,
              sessionId,
              patches,
              {
                objective: baseObjective,
                editStrategy: inferEditStrategyFromPatches(patches),
              }
            )
            changedFiles.push(...changedPaths)
            const cp = await createPostApplyCheckpoint(current.id, sessionId, batchId, patches)
            await push({ checkpoints: [...current.checkpoints, cp] })
          } catch (e) {
            const msg =
              e instanceof PatchPersistenceError
                ? e.message
                : e instanceof Error
                  ? e.message
                  : 'Apply failed'
            emit('status', msg.slice(0, 400))
            await push({ status: 'failed_needs_user', error: msg.slice(0, 500) }, 'failed_needs_user')
            break
          }
        }
        // skip duplicate apply block below
        patches = []
      } else if (!shouldAutoApplyPatches(approvalMode, avgConf, patches.length)) {
        await persistPatches(sessionId, patches, mergeSuggestedCommands([], plan, patches))
        const approved = await gateOnUserApproval(
          callbacks,
          push,
          'apply_patches',
          `Low confidence (${Math.round(avgConf)}%) — approve to apply ${patches.length} file(s)`,
          { patches }
        )
        if (!approved) break
        await push({ pendingApproval: undefined, patches: [] })
      }

      if (patches.length > 0 && !alreadyAppliedInLoop) {
        await push({ status: 'applying' }, 'applying')
        emit('action', 'Applying patches to repository…')
        let batchId: string
        let changedPaths: string[]
        try {
          const applied = await applyPatchesToRepo(project.id, sessionId, patches, {
            objective: baseObjective,
            editStrategy: inferEditStrategyFromPatches(patches),
            constraintPolicy: editConstraints,
          })
          batchId = applied.batchId
          changedPaths = applied.changedPaths
        } catch (e) {
          const msg =
            e instanceof PatchPersistenceError
              ? e.message
              : e instanceof Error
                ? e.message
                : 'Apply failed'
          emit('status', msg.slice(0, 400))
          await push({ status: 'failed_needs_user', error: msg.slice(0, 500) }, 'failed_needs_user')
          break
        }
        changedFiles.push(...changedPaths)
        const cp = await createPostApplyCheckpoint(current.id, sessionId, batchId, patches)
        useWorkspaceStore.getState().recordAction({
          type: 'patch-apply',
          status: 'accepted',
          summary: `Autonomous apply: ${changedPaths.length} file(s)`,
        })

        await push({
          checkpoints: [...current.checkpoints, cp],
          confidence: Math.min(95, current.confidence + 8),
        })
      } else if (alreadyAppliedInLoop && patches.length > 0) {
        const cp = await createPostApplyCheckpoint(
          current.id,
          sessionId,
          `tool-loop-${current.attemptCount}`,
          patches
        )
        await push({
          checkpoints: [...current.checkpoints, cp],
          confidence: Math.min(95, current.confidence + 8),
        })
      }

      bumpPreviewAfterEdits(project.id)
      void restartDevServerIfCrashed(project.id, (m) => emit('action', m), {
        cwd: greenfieldChildProjectCwd ?? undefined,
      })

      if (!useFullVerification) {
        await push({ status: 'starting_server' }, 'starting_server')
        const preview = await ensureDevServerAndPreview(
          project.id,
          (m) => emit('action', m),
          { cwd: greenfieldChildProjectCwd ?? undefined }
        )
        if (preview.ok) {
          devServerStarted = true
          previewUpdated = true
          await push({ status: 'preview_ready', completedAt: Date.now() }, 'preview_ready')
        }
        emit('action', 'Light verification (execution budget) — dev-server diagnostics only…')
        const { technical: fastTechnical, diagnostics: fastDiags } = buildFastTierTechnicalStatus({
          changedFilesCount: changedFiles.length,
          previewOk: preview.ok,
        })
        if (fastDiags.length) {
          await push({ lastDiagnostics: fastDiags })
        }
        if (!fastTechnical.buildPassed) {
          emit('status', 'Dev server reports blocking errors — review diagnostics')
        }
        const fastFinish = await tryFinishRunAfterTechnicalSuccess(fastTechnical)
        if (fastFinish === 'retry') continue
        break
      }

      // npm install once if needed (skipped in offline mode — no registry)
      if (!installRan) {
        if (isOfflineMode(useAppStore.getState().settings)) {
          emit('action', OFFLINE_MODE_NPM_MESSAGE)
          installRan = true
        } else {
          await push({ status: 'installing' }, 'installing')
          emit('terminal', '$ npm install')
          const installRes = await runAgentCommand(project.id, 'npm install', {
            confirmed: shouldAutoRunCommand(approvalMode, 'allowed'),
            timeoutMs: commandTimeoutFromBudget('npm install', execBudget),
            cwd: greenfieldChildProjectCwd ?? undefined,
          })
          installRan = true
          if (installRes.output) {
            emit('terminal', installRes.output.slice(-400))
            await push({ commandsRun: [...current.commandsRun, 'npm install'] })
          }
        }
      }

      // COMMANDS + VERIFY
      await push({ status: 'running' }, 'running')
      const executionPlanCommands = current.executionPlan
        .filter((s) => s.kind === 'command' && s.command)
        .map((s) => s.command!)
        .filter(Boolean)
      const cmdsToRun = isErrorFix
        ? buildTargetedRepairVerifyCommands(patches)
        : domainCtx.runStartedAsGreenfield
          ? (() => {
              emit('status', 'greenfieldBuildPipeline=mandatory')
              return [] as string[]
            })()
          : buildFocusedVerificationCommands({
              patches,
              executionPlanCommands,
              includeFullBuild: useFullVerification,
            })

      if (
        shouldRunGreenfieldMandatoryPipeline({
          objective,
          isErrorFix,
          hadGreenfieldStart: domainCtx.runStartedAsGreenfield,
        })
      ) {
        emit('status', formatAgentCycleLog('observe', 'build_pipeline'))
        const pipeline = await runGreenfieldBuildPipeline({
          projectId: project.id,
          patches,
          commandCwd: greenfieldChildProjectCwd ?? undefined,
          skipNpmInstallIfScaffoldInstalled:
            scaffoldJustCompleted && scaffoldNpmInstallComplete,
          confirmed: shouldAutoRunCommand(approvalMode, 'allowed'),
          onTerminal: (line) => emit('terminal', line),
          onStatus: (line) => emit('status', line),
        })
        greenfieldBuildPipelineOk = pipeline.ok
        emit('status', formatGreenfieldBuildPipelineLog(pipeline))
        if (!pipeline.ok) {
          emit('status', formatAgentCycleLog('repair', 'build_pipeline_failed'))
        }
        if (pipeline.steps.length) {
          await push({
            commandsRun: [
              ...current.commandsRun,
              ...pipeline.steps.map((s) => s.command),
            ],
            terminalSnippet: pipeline.steps.at(-1)?.output.slice(-2000),
          })
        }
      }

      for (const cmd of cmdsToRun.slice(0, execBudget.maxVerifyCommands)) {
        if (!callbacks.shouldContinue()) break
        const policy = evaluateCommand(cmd)
        if (policy.tier === 'blocked') continue

        const autoRun = shouldAutoRunCommand(approvalMode, policy.tier)

        if (!autoRun) {
          emit('action', `Needs approval (not auto-run): ${cmd}`)
          continue
        }

        emitStatusStep(formatVerificationProgressLabel(cmd), {
          status: 'running',
          tool: 'run_terminal',
        })
        emit('terminal', `$ ${cmd}`)
        const result = await runAgentCommand(project.id, cmd, {
          confirmed: policy.tier === 'allowed' || autoRun,
          timeoutMs: commandTimeoutFromBudget(cmd, execBudget),
          cwd: greenfieldChildProjectCwd ?? undefined,
        })

        const terminalSnippet = [result.output, result.error]
          .filter(Boolean)
          .join('\n')

        if (result.output) {
          emit('terminal', result.output.slice(-280))
        }

        // Always update terminalSnippet, even if empty.
        // If the latest typecheck passes with no output, we still need to clear
        // the previous error snapshot or the repair loop can repeat stale diags.
        await push({
          terminalSnippet: terminalSnippet.slice(-2000),
          commandsRun: recordCommandInMemory(current, cmd),
        })

        if (isErrorFix) {
          emit('status', formatRepairProgressLabel(
              'build_result',
              result.ok ? `${cmd} passed` : `${cmd} failed — see output above`
            )
          )
        }

        if (result.requiresConfirmation) {
          emit('action', `Command needs confirmation: ${cmd}`)
        }
      }

      // VERIFY
      await push({ status: 'verifying' }, 'verifying')
      emitStatusStep('Verifying build…', { status: 'running', tool: 'read_diagnostics' })

      useWorkspaceStore.getState().syncDiagnosticsFromLogs()
      const devLogs = useDesktopStore.getState().devServerLogs
      const fromDev = parseStructuredDiagnostics(devLogs, 'dev-server')
      const fromTerm = current.terminalSnippet
        ? parseStructuredDiagnostics(
            current.terminalSnippet.split('\n').map((line, i) => ({
              ts: Date.now() + i,
              line,
            })),
            'dev-server'
          )
        : []
      // During repair passes, prefer the fresh terminal snippet diagnostics.
      // `devServerLogs` can contain stale compiler errors from earlier runs.
      let unique = isErrorFix
        ? mergeDiagnosticsForRepair(
            enrichDiagnosticsFromCommandOutput(
              [],
              current.terminalSnippet,
              'build'
            ),
            projectState.lastDiagnostics
          )
        : (() => {
            const merged = mergeStructuredDiagnostics(fromDev, fromTerm)
            return enrichDiagnosticsFromCommandOutput(
              merged,
              current.terminalSnippet,
              'build'
            )
          })()

      await push({ lastDiagnostics: unique })

      const uniqChanged = [...new Set(changedFiles)]
      progressTracker.record({
        diagnosticSignature: diagnosticsSignature(unique),
        fileFingerprint: await fingerprintProjectFiles(project.id, uniqChanged),
        changedFileCount: uniqChanged.length,
      })
      recordRunTelemetry(run.id, { editAttempts: current.attemptCount })

      if (progressTracker.isStalled()) {
        await rollbackLatestPostApplyCheckpoint('no progress')
        emit('status', NO_PROGRESS_USER_MESSAGE)
        await push(
          {
            status: 'failed_needs_user',
            error: NO_PROGRESS_USER_MESSAGE,
            pendingApproval: undefined,
          },
          'failed_needs_user'
        )
        break
      }

      if (!hasBlockingErrors(unique) && greenfieldBuildPipelineOk) {
        emitStatusStep('Build verification passed', { status: 'done' })
        await push({ status: 'starting_server' }, 'starting_server')
        emitStatusStep('Starting dev server…', { status: 'running', tool: 'run_terminal' })
        const preview = await ensureDevServerAndPreview(
          project.id,
          (m) => emit('action', m),
          { cwd: greenfieldChildProjectCwd ?? undefined }
        )
        devServerStarted = preview.ok || devServerStarted
        if (preview.ok) {
          previewUpdated = true
          await push({ status: 'preview_ready' }, 'preview_ready')
          emitStatusStep('Preview updated', {
            status: 'done',
            body: preview.url ?? undefined,
          })
          bumpPreviewAfterEdits(project.id)
        }
        const technical: RunTechnicalStatus = {
          patchesApplied: changedFiles.length > 0,
          buildPassed:
            greenfieldBuildPipelineOk && !hasBlockingErrors(unique),
          previewRunning: devServerStarted,
          diagnosticsClear: !hasBlockingErrors(unique),
        }
        const finish = await tryFinishRunAfterTechnicalSuccess(technical)
        if (finish === 'retry') continue
        break
      }

      if (diagnosticsBeforeRepair.length > 0) {
        current.taskMemory = noteRepairOutcome(current.taskMemory, {
          beforeDiags: diagnosticsBeforeRepair,
          afterDiags: unique,
          strategy: repairStrategyLevel,
        })
      }

      // Dependency-aware repair (Phase A): when the build fails on missing
      // imported modules, create compile-safe stubs for them first so the next
      // compile can resolve the graph. Driven by the dependency structure, not
      // by "the first error file". Bounded so it can't loop forever.
      if (hasBlockingErrors(unique) && !dependencyRepairExhausted) {
        const knownPaths = [
          ...(projectFileMap?.existingPaths ?? new Set<string>()),
          ...changedFiles,
        ]
        const depRepair = await tryApplyDependencyAwareRepair({
          projectId: project.id,
          sessionId,
          diagnostics: unique,
          knownPaths,
          loadFile: (p) => loadFileContentFromIndex(project.id, p),
          objective: baseObjective,
        })
        if (depRepair.ok && depRepair.createdPaths.length > 0) {
          dependencyRepairRounds += 1
          if (dependencyRepairRounds >= MAX_DEPENDENCY_REPAIR_ROUNDS) {
            dependencyRepairExhausted = true
          }
          for (const p of depRepair.createdPaths) {
            if (!changedFiles.includes(p)) changedFiles.push(p)
          }
          bumpPreviewAfterEdits(project.id)
          emit(
            'action',
            `Dependency-aware repair created ${depRepair.createdPaths.length} missing module(s): ${depRepair.createdPaths.join(', ')}`
          )
          const tscAfterDeps = await runAgentCommand(project.id, 'npx tsc --noEmit', {
            confirmed: true,
            timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
            cwd: greenfieldChildProjectCwd ?? undefined,
          })
          if (tscAfterDeps.output) {
            await push({
              terminalSnippet: tscAfterDeps.output.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput([], tscAfterDeps.output, 'build')
          await push({ lastDiagnostics: unique })
          if (!hasBlockingErrors(unique)) {
            continue
          }
        } else {
          // No missing modules to create — don't retry this each iteration.
          dependencyRepairExhausted = true
        }
      }

      if (domainCtx.runStartedAsGreenfield && hasBlockingErrors(unique)) {
        const repairPlannedPaths = resolveGreenfieldGenerationFilePaths({
          greenfieldPlan: greenfieldPlannerPlan,
          objective: baseObjective,
        })
        if (requiresGreenfieldAppIntegration(repairPlannedPaths)) {
          const repairAppPath = resolveGreenfieldAppEntryPath(repairPlannedPaths)
          if (repairAppPath) {
            const appBeforeRepair =
              (await loadFileContentFromIndex(project.id, repairAppPath)) ?? ''
            const repairAssemblyPlan = buildAppAssemblyPlan(repairPlannedPaths)
            const repairRelated: Record<string, string> = {}
            for (const p of repairPlannedPaths) {
              if (
                !/\/(api|auth|csv)\.ts$/i.test(p) &&
                !/types\/index\.ts$/i.test(p) &&
                !/ItemTable\.tsx$/i.test(p) &&
                !/EntryForm\.tsx$/i.test(p) &&
                !/AuthScreen\.tsx$/i.test(p)
              ) {
                continue
              }
              const norm = normalizeRepoPath(p) || p
              const body = await loadFileContentFromIndex(project.id, norm)
              if (body?.trim()) repairRelated[norm] = body
            }
            const appNeedsReassembly =
              repairAssemblyPlan &&
              greenfieldAppNeedsReassembly(
                appBeforeRepair,
                repairAssemblyPlan,
                repairRelated
              )
            if (repairAssemblyPlan && !appNeedsReassembly) {
              emit(
                'status',
                formatAppAssemblyPhaseLog(
                  'repair_skipped',
                  'App.tsx integrated and matches api/auth signatures'
                )
              )
            } else if (repairAssemblyPlan && appNeedsReassembly) {
              emit(
                'status',
                formatAppAssemblyPhaseLog('repair_before_ts', repairAppPath)
              )
              const assembly = await runGreenfieldAppAssembly({
                projectId: project.id,
                sessionId,
                objective: baseObjective,
                settings,
                plannedPaths: repairPlannedPaths,
                allowDiskApply: shouldAutoApplyPatches(approvalMode),
                runCreatedFilePaths,
                onLog: (line) => emit('status', line),
              })
              if (assembly.ok && assembly.patch) {
                patches = [...patches, assembly.patch]
                await persistPatches(
                  sessionId,
                  patches,
                  mergeSuggestedCommands(
                    Array.isArray(current.suggestedCommands)
                      ? current.suggestedCommands
                      : [],
                    plan,
                    patches
                  )
                )
                if (!changedFiles.includes(repairAppPath)) {
                  changedFiles.push(repairAppPath)
                }
                bumpPreviewAfterEdits(project.id)
                emit('status', `Assembled App.tsx: ${repairAppPath}`)
                const tscAfterAssembly = await runAgentCommand(
                  project.id,
                  'npx tsc --noEmit',
                  {
                    confirmed: true,
                    timeoutMs: commandTimeoutFromBudget(
                      'npx tsc --noEmit',
                      execBudget
                    ),
                    cwd: greenfieldChildProjectCwd ?? undefined,
                  }
                )
                if (tscAfterAssembly.output) {
                  await push({
                    terminalSnippet: tscAfterAssembly.output.slice(-2000),
                    commandsRun: recordCommandInMemory(
                      current,
                      'npx tsc --noEmit'
                    ),
                  })
                }
                unique = enrichDiagnosticsFromCommandOutput(
                  [],
                  tscAfterAssembly.output,
                  'build'
                )
                await push({ lastDiagnostics: unique })
                if (!hasBlockingErrors(unique)) {
                  continue
                }
              }
            }
          }
        }
      }

      const ts2652Diag = unique.find(isAppTs2652Diagnostic)
      if (ts2652Diag?.file) {
        const beforeApp =
          (await loadFileContentFromIndex(project.id, ts2652Diag.file)) ?? ''
        const ts2652Fix = await tryApplyAppTs2652Repair({
          projectId: project.id,
          sessionId,
          path: ts2652Diag.file,
          before: beforeApp,
          objective: baseObjective,
        })
        if (ts2652Fix.ok) {
          changedFiles.push(ts2652Fix.path)
          bumpPreviewAfterEdits(project.id)
          emit(
            'status',
            `Repaired TS2652 duplicate App export in ${ts2652Fix.path}`
          )
          const tsc = await runAgentCommand(project.id, 'npx tsc --noEmit', {
            confirmed: true,
            timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
          })
          if (tsc.output) {
            await push({
              terminalSnippet: tsc.output.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput([], tsc.output, 'build')
          await push({ lastDiagnostics: unique })
          if (!hasBlockingErrors(unique)) {
            continue
          }
        } else if (ts2652Fix.reason !== 'no_repair_needed') {
          emit('status', `TS2652 auto-repair skipped: ${ts2652Fix.reason}`
          )
        }
      }

      const ts2872Diag = findPrimaryTs2872Diagnostic(unique)
      if (ts2872Diag?.file) {
        const beforeApp =
          (await loadFileContentFromIndex(project.id, ts2872Diag.file)) ?? ''
        const ts2872Fix = await tryApplyTs2872SurgicalRepair({
          projectId: project.id,
          sessionId,
          path: ts2872Diag.file,
          before: beforeApp,
          line: ts2872Diag.line,
          objective: baseObjective,
        })
        if (ts2872Fix.ok) {
          changedFiles.push(ts2872Fix.path)
          bumpPreviewAfterEdits(project.id)
          emit('status', `Applied surgical TS2872 fix on ${ts2872Fix.path}:${ts2872Diag.line ?? '?'}`
          )
          const tsc = await runAgentCommand(project.id, 'npx tsc --noEmit', {
            confirmed: true,
            timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
          })
          if (tsc.output) {
            await push({
              terminalSnippet: tsc.output.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput([], tsc.output, 'build')
          await push({ lastDiagnostics: unique })
          if (!hasBlockingErrors(unique)) {
            continue
          }
        } else if (ts2872Fix.reason !== 'no_surgical_pattern') {
          emit('status', `TS2872 auto-repair skipped: ${ts2872Fix.reason}`)
        }
      }

      const ts2454Diag = findPrimaryTs2454Diagnostic(unique)
      if (ts2454Diag?.file) {
        const before2454 =
          (await loadFileContentFromIndex(project.id, ts2454Diag.file)) ?? ''
        const ts2454Fix = await tryApplyTs2454SurgicalRepair({
          projectId: project.id,
          sessionId,
          path: ts2454Diag.file,
          before: before2454,
          line: ts2454Diag.line,
          objective: `${baseObjective}\n${ts2454Diag.message}`,
        })
        if (ts2454Fix.ok) {
          changedFiles.push(ts2454Fix.path)
          bumpPreviewAfterEdits(project.id)
          emit('status', `Applied surgical TS2454 fix on ${ts2454Fix.path}:${ts2454Diag.line ?? '?'}`
          )
          const tsc = await runAgentCommand(project.id, 'npx tsc --noEmit', {
            confirmed: true,
            timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
          })
          if (tsc.output) {
            await push({
              terminalSnippet: tsc.output.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput([], tsc.output, 'build')
          await push({ lastDiagnostics: unique })
          if (!hasBlockingErrors(unique)) {
            continue
          }
        } else if (ts2454Fix.reason !== 'no_surgical_pattern') {
          emit('status', `TS2454 auto-repair skipped: ${ts2454Fix.reason}`)
        }
      }

      const ts7006Diags = findAllTs7006Diagnostics(unique)
      const ts7006File = ts7006Diags.find((d) => d.file)?.file
      if (ts7006File) {
        const before7006 =
          (await loadFileContentFromIndex(project.id, ts7006File)) ?? ''
        const ts7006Fix = await tryApplyAllTs7006SurgicalRepair({
          projectId: project.id,
          sessionId,
          path: ts7006File,
          before: before7006,
          diagnostics: ts7006Diags.filter((d) => !d.file || d.file === ts7006File),
          objective: baseObjective,
          runTsc: async (pid) =>
            runAgentCommand(pid, 'npx tsc --noEmit', {
              confirmed: true,
              timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
            }),
        })
        if (ts7006Fix.ok) {
          changedFiles.push(ts7006Fix.path)
          bumpPreviewAfterEdits(project.id)
          emit('status', `Applied surgical TS7006 fix (${ts7006Fix.edits.length} parameter(s)) on ${ts7006Fix.path}`
          )
          if (ts7006Fix.tscOutput) {
            await push({
              terminalSnippet: ts7006Fix.tscOutput.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput(
            [],
            ts7006Fix.tscOutput ?? '',
            'build'
          )
          await push({ lastDiagnostics: unique })
          if (ts7006Fix.tscPassed || !hasBlockingErrors(unique)) {
            continue
          }
          if (ts7006Fix.remainingTs7006?.length) {
            emit('status', `TS7006 partial fix — remaining: ${ts7006Fix.remainingTs7006.slice(0, 3).join('; ')}`
            )
          }
        } else if (ts7006Fix.reason !== 'no_surgical_pattern' && ts7006Fix.reason !== 'no_ts7006_diagnostics') {
          emit('status', `TS7006 auto-repair skipped: ${ts7006Fix.reason}${ts7006Fix.details?.skipped.length ? ` (${ts7006Fix.details.skipped.length} unmatched)` : ''}`
          )
        }
      }

      const ts2322Diag = findPrimaryTs2322Diagnostic(unique)
      if (ts2322Diag?.file) {
        const before2322 =
          (await loadFileContentFromIndex(project.id, ts2322Diag.file)) ?? ''
        const ts2322Fix = await tryApplyAllTs2322SurgicalRepair({
          projectId: project.id,
          sessionId,
          path: ts2322Diag.file,
          before: before2322,
          diagnostics: unique.filter((d) => !d.file || d.file === ts2322Diag.file),
          objective: baseObjective,
          runTsc: async (pid) =>
            runAgentCommand(pid, 'npx tsc --noEmit', {
              confirmed: true,
              timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
            }),
        })
        if (ts2322Fix.ok) {
          changedFiles.push(ts2322Fix.path)
          bumpPreviewAfterEdits(project.id)
          emit('status', `Applied surgical TS2322 fix (${ts2322Fix.edits.length} edit(s)) on ${ts2322Fix.path}:${ts2322Diag.line ?? '?'}`
          )
          if (ts2322Fix.tscOutput) {
            await push({
              terminalSnippet: ts2322Fix.tscOutput.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput(
            [],
            ts2322Fix.tscOutput ?? '',
            'build'
          )
          await push({ lastDiagnostics: unique })
          if (ts2322Fix.tscPassed || !hasBlockingErrors(unique)) {
            continue
          }
          if (ts2322Fix.remainingTs2322?.length) {
            emit('status', `TS2322 partial fix — remaining: ${ts2322Fix.remainingTs2322.slice(0, 3).join('; ')}`
            )
          }
        } else if (
          ts2322Fix.reason !== 'no_surgical_pattern' &&
          ts2322Fix.reason !== 'no_ts2322_diagnostics'
        ) {
          emit('status', `TS2322 auto-repair skipped: ${ts2322Fix.reason}`)
        }
      }

      const errSig = normalizeTsErrorSignature(unique)
      blockFullRegeneration = shouldBlockFullRegeneration(unique, current.taskMemory)
      repairStrategyLevel = selectRepairStrategy({
        diags: unique,
        memory: current.taskMemory,
        current: repairStrategyLevel,
      })

      if (blockFullRegeneration && repairStrategyLevel === 'full_regeneration') {
        repairStrategyLevel = 'targeted_patch'
        emit('status', 'Localized TypeScript errors — using line-targeted patch only')
      }

      const nextStrategy = getNextRepairStrategy({
        memory: current.taskMemory,
        signature: errSig,
        current: repairStrategyLevel,
        blockRegeneration: blockFullRegeneration,
      })

      const tsRepeatedStop = runGuard.evaluateRepeatedFailure(
        `ts:${errSig}`,
        lifecycleCtx(),
        'build_failed'
      )
      if (
        nextStrategy === 'stop' ||
        isRepeatedErrorSignature(current.retryHistory, errSig) ||
        tsRepeatedStop
      ) {
        await rollbackLatestPostApplyCheckpoint('repeated build errors')
        if (tsRepeatedStop) {
          await stopRunForLifecycle(tsRepeatedStop)
          break
        }
        const blocker = buildRepeatedErrorBlockerMessage(unique)
        emit('status', blocker.split('\n')[0] ?? 'Same error — stopping')
        await push(
          {
            status: 'failed_needs_user',
            error: `${blocker}\n\n${buildAgentRunFailureReport(current)}`,
            pendingApproval: undefined,
          },
          'failed_needs_user'
        )
        break
      }

      if (nextStrategy === 'minimal_safe') {
        const targetPath =
          unique.find((d) => d.severity === 'error' && d.file)?.file ?? 'src/App.tsx'
        const beforeContent =
          (await loadFileContentFromIndex(project.id, targetPath)) ??
          ''
        const applied = await tryApplyMinimalSafeAppPatch({
          projectId: project.id,
          sessionId,
          path: targetPath,
          objective: baseObjective,
          before: beforeContent,
          settings,
        })
        if (applied.ok) {
          changedFiles.push(applied.path)
          current.taskMemory = recordTsRepairAttempt(
            current.taskMemory,
            errSig,
            'minimal_safe',
            false
          )
          emit('status', 'Applied minimal safe App.tsx after repeated TypeScript errors'
          )
          const tsc = await runAgentCommand(project.id, 'npx tsc --noEmit', {
            confirmed: true,
            timeoutMs: commandTimeoutFromBudget('npx tsc --noEmit', execBudget),
          })
          if (tsc.output) {
            await push({
              terminalSnippet: tsc.output.slice(-2000),
              commandsRun: recordCommandInMemory(current, 'npx tsc --noEmit'),
            })
          }
          unique = enrichDiagnosticsFromCommandOutput([], tsc.output, 'build')
          await push({ lastDiagnostics: unique })
          if (!hasBlockingErrors(unique)) {
            continue
          }
        }
        repairStrategyLevel = 'targeted_patch'
      }

      if (nextStrategy === 'targeted_patch' && repairStrategyLevel === 'full_regeneration') {
        repairStrategyLevel = 'targeted_patch'
        editStrategy = 'surgical'
        emit('status', 'Switching from full regeneration to targeted TypeScript patch'
        )
      }

      const firstErr = unique.find((d) => d.severity === 'error')
      const errDetail = firstErr
        ? `${firstErr.file ?? 'project'}${firstErr.line ? `:${firstErr.line}` : ''} — ${firstErr.message.slice(0, 100)}`
        : 'see diagnostics'
      emit('status', formatRepairProgressLabel('error_found', errDetail))

      emitStatusStep('Fixing TypeScript errors (targeted patch)…', {
        status: 'running',
        tool: 'read_diagnostics',
        body: formatDiagnosticsForPrompt(unique, 5),
      })
      focusDiagnosticsPanel()
      emit('retry', formatDiagnosticsForPrompt(unique, 3))
      current.retryHistory = recordRetry(
        current.retryHistory,
        current.attemptCount,
        'Build/dev errors remain',
        unique,
        errSig
      )
      current = {
        ...current,
        taskMemory: appendMemoryNote(
          current.taskMemory,
          'rejectedFixes',
          `Attempt ${current.attemptCount} left ${unique.length} error(s)`
        ),
      }

      diagnosticsBeforeRepair = unique
      if (blockFullRegeneration) {
        current.taskMemory = {
          ...current.taskMemory,
          regenerationProhibited: true,
        }
      }

      errorFixAttempts += 1

      const repairFileContents: Record<string, string> = {}
      for (const d of unique) {
        if (d.file) {
          const body = await loadFileContentFromIndex(project.id, d.file)
          if (body != null) repairFileContents[d.file] = body
        }
      }
      const repairBatch = buildErrorFixBatch({
        diagnostics: unique,
        fileContents: repairFileContents,
      })
      if (repairBatch) {
        errorFixBatchTargets = repairBatch.targets
        errorFixTarget = repairBatch.primaryTarget
        emit(
          'action',
          `Repair batch (${repairBatch.group.label}): ${repairBatch.targets.map((t) => t.filePath).join(', ')}`
        )
        if (errorFixBatchTargets.length > 1) {
          plan = constrainPlanToErrorFixTargets(plan, errorFixBatchTargets, catalog)
        }
      } else {
        const errFile = unique.find((d) => d.severity === 'error' && d.file)
        if (errFile?.file) {
          errorFixTarget = { filePath: errFile.file, line: errFile.line }
          errorFixBatchTargets = [errorFixTarget]
          emit('action', formatRepairProgressLabel('file_changed', errFile.file))
        }
      }

      current.taskMemory = recordTsRepairAttempt(
        current.taskMemory,
        errSig,
        repairStrategyLevel,
        true
      )

      adaptiveRepairBudget = recordProgress(adaptiveRepairBudget, {
        timestamp: Date.now(),
        errorCount: unique.filter((d) => d.severity === 'error').length,
        filesApplied: changedFiles.length,
      })
      const budgetDecision = evaluateBudget(adaptiveRepairBudget)
      emit('status', formatBudgetDecisionLog(budgetDecision))
      // Static cap is the floor; progress can extend it up to the hard ceiling.
      const effectiveMaxAttempts = Math.max(
        errorFixMaxAttempts,
        budgetDecision.effectiveMaxRepairAttempts
      )

      if (errorFixAttempts > effectiveMaxAttempts || budgetDecision.shouldStop) {
        await rollbackLatestPostApplyCheckpoint('error-fix retry limit')
        const why =
          budgetDecision.stopReason === 'no_progress'
            ? 'no measurable progress'
            : budgetDecision.stopReason === 'hard_cap_time'
              ? 'time budget exhausted'
              : `${effectiveMaxAttempts} repair attempt(s)`
        emit('status', `Repair passes exhausted (${why}) — needs user help`)
        const repairMsg = `Agent could not fix errors after ${errorFixAttempts} repair attempt(s) (${why}).\n\n${buildAgentRunFailureReport(current)}`
        await push(
          {
            status: 'failed_needs_user',
            error: repairMsg,
            pendingApproval: undefined,
          },
          'failed_needs_user'
        )
        break
      }

      objective =
        buildRepairStrategyObjective(baseObjective, unique, current.taskMemory) +
        buildDiagnosticMemoryPrompt(current.taskMemory) +
        (repairBatch ? buildErrorFixBatchPromptNote(repairBatch) : '')
      isErrorFix = true
      editStrategy = 'surgical'
      repairStrategyLevel = 'targeted_patch'
      forceDeterministicTemplate = false
      current.taskMemory = appendMemoryNote(
        current.taskMemory,
        'rejectedFixes',
        `TS repair ${repairStrategyLevel}: ${errSig.slice(0, 120)}`
      )

      emit('status', formatRepairProgressLabel('fix_applied', 'Starting targeted patch (no full file rewrite)')
      )
      await push({ status: 'fixing_errors' }, 'fixing_errors')

      if (shouldAskUser(current.confidence, threshold, current.attemptCount, maxAttempts)) {
        const approved = await gateOnUserApproval(
          callbacks,
          push,
          'retry',
          `Confidence ${current.confidence}% — retry with error context?`
        )
        if (!approved) break
        await push({ pendingApproval: undefined, status: 'retrying' }, 'retrying')
        continue
      }

      await push({ status: 'retrying' }, 'retrying')
    }

    const normalized = normalizeRunStatusAfterLoopExit(
      current.status,
      current.attemptCount,
      maxAttempts
    )
    if (normalized.status !== current.status || normalized.error) {
      await push(
        {
          status: normalized.status,
          error: normalized.error ?? current.error,
          pendingApproval: undefined,
        },
        normalized.status
      )
    }

    // A technically successful run = build/preview succeeded. `preview_ready` is a
    // success state too. Only `completed` was previously treated as ok, which
    // downgraded working runs to FAILED whenever the loop ended on a healthy
    // preview without a final `completed` push. (Optional-phase warnings keep
    // status `completed` and surface via notices, so ok stays true there.)
    const ok = current.status === 'completed' || current.status === 'preview_ready'
    const summaryByStatus: Partial<Record<AgentRunStatus, string>> = {
      completed: `Completed: ${changedFiles.length} file(s) changed`,
      preview_ready: `Completed: ${changedFiles.length} file(s) changed, preview updated`,
      completed_partial: `Partial completion: ${current.taskVerification?.missingRequired.slice(0, 3).join('; ') ?? 'requirements missing'}`,
      verification_failed: `Verification failed: ${current.error ?? current.taskVerification?.missingRequired.slice(0, 3).join('; ') ?? 'requirements not met'}`,
      failed_no_edits:
        current.error ??
        `${FAILED_NO_EDITS_REASON}. ${FAILED_NO_EDITS_SUGGESTION}`,
      failed_no_full_content:
        current.error ??
        `${FAILED_NO_EDITS_REASON}. ${FAILED_NO_EDITS_SUGGESTION}`,
      partial_applied: current.error ?? 'Broad UI direct generation partially applied',
    }
    const result: AgentResult = {
      ok,
      runId: current.id,
      status: current.status,
      summary:
        summaryByStatus[current.status] ??
        current.error ??
        `Ended: ${current.status}`,
      changedFiles: [...new Set(changedFiles)],
      commandsRun: current.commandsRun,
      attempts: current.attemptCount,
      confidence: current.confidence,
      diagnosticsRemaining: current.lastDiagnostics.filter((d) => d.severity === 'error').length,
    }
    mergeToolLoopTelemetryIntoRun(run.id, settings.model)
    const telemetryNote = formatRunTelemetrySummary(run.id)
    if (telemetryNote) emit('status', telemetryNote)

    await finalizeCompletion(result)
    return result
  } catch (e) {
    if (e instanceof AgentStageTimeoutError) {
      const msg = `${e.message}\n\nNext: Retry the agent run or check Settings → Rescan index.`
      await push({ status: 'failed', error: msg }, 'failed')
      emit('status', msg)
      const result: AgentResult = {
        ok: false,
        runId: current.id,
        status: 'failed',
        summary: e.message,
        changedFiles: [],
        commandsRun: current.commandsRun,
        attempts: current.attemptCount,
        confidence: current.confidence,
        diagnosticsRemaining: 0,
      }
      await finalizeCompletion(result)
      return result
    }
    if (e instanceof RunPausedForLaterError) {
      emit('status', 'Provider paused — your progress is saved. Resume when ready or switch providers.'
      )
      await push(
        { status: 'paused', error: undefined, pendingApproval: undefined },
        'paused'
      )
      const result: AgentResult = {
        ok: false,
        runId: current.id,
        status: 'paused',
        summary: e.message,
        changedFiles,
        commandsRun: current.commandsRun,
        attempts: current.attemptCount,
        confidence: current.confidence,
        diagnosticsRemaining: current.lastDiagnostics.length,
      }
      await finalizeCompletion(result)
      return result
    }
    if (e instanceof OpenRouterModelUnavailableError) {
      emit('status', e.message)
      await push(
        {
          status: 'waiting_user',
          error: undefined,
          pendingApproval: {
            stepId: 'openrouter_model_unavailable',
            message: e.message,
          },
        },
        'waiting_user'
      )
      const result: AgentResult = {
        ok: false,
        runId: current.id,
        status: 'waiting_user',
        summary: e.message,
        changedFiles,
        commandsRun: current.commandsRun,
        attempts: current.attemptCount,
        confidence: current.confidence,
        diagnosticsRemaining: current.lastDiagnostics.length,
      }
      return result
    }
    const internalFailure = await failForInternalAgentSourceError(e)
    if (internalFailure) {
      await finalizeCompletion(internalFailure)
      return internalFailure
    }
    const msg = e instanceof Error ? e.message : 'Run failed'
    const withDiagnostics = `${msg}\n\n${buildAgentRunFailureReport(current)}`
    await push({ status: 'failed', error: withDiagnostics }, 'failed')
    emit('status', msg)
    const result: AgentResult = {
      ok: false,
      runId: current.id,
      status: 'failed',
      summary: msg,
      changedFiles,
      commandsRun: current.commandsRun,
      attempts: current.attemptCount,
      confidence: current.confidence,
      diagnosticsRemaining: current.lastDiagnostics.length,
    }
    await finalizeCompletion(result)
    return result
  } finally {
    releaseShadowBaseline(project.id, run.id)
  }
}

function cancelledResult(run: AgentRun): AgentResult {
  return {
    ok: false,
    runId: run.id,
    status: 'cancelled',
    summary: 'Cancelled',
    changedFiles: [],
    commandsRun: run.commandsRun,
    attempts: run.attemptCount,
    confidence: run.confidence,
    diagnosticsRemaining: run.lastDiagnostics.length,
  }
}

export function createInitialRun(
  taskId: string,
  projectId: string,
  sessionId: string,
  objective: string,
  approvalMode: RunApprovalMode = 'auto_safe',
  providerOverride: AgentProviderOverride = 'settings_default'
): AgentRun {
  const now = Date.now()
  return {
    id: generateId(),
    taskId,
    projectId,
    sessionId,
    objective,
    status: 'idle',
    approvalMode,
    selectedProviderOverride: providerOverride,
    attemptCount: 0,
    maxAttempts: getActiveAgentExecutionBudget().maxRunAttempts,
    confidence: 50,
    uncertaintyThreshold: 45,
    relatedFiles: [],
    commandsRun: [],
    appliedEdits: [],
    checkpoints: [],
    retryHistory: [],
    taskMemory: createEmptyTaskMemory(),
    reasoningSummary: '',
    executionPlan: [],
    currentStepIndex: 0,
    streamLog: [],
    plan: null,
    patches: [],
    lastDiagnostics: [],
    terminalSnippet: '',
    startedAt: now,
    updatedAt: now,
  }
}
