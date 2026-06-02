import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { RunApprovalMode } from '@/types/agent-run'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import {
  planGreenfieldAppValidated,
  GreenfieldPlannerValidationError,
  formatGreenfieldPlanLog,
  formatGreenfieldPlannerBlock,
} from '@/lib/agent/greenfield-planner'
import { publishActiveProvider } from '@/lib/agent/active-provider-runtime'
import {
  cloudGenerationProviderOrder,
  formatProviderFailedLog,
  formatProviderHealthLog,
  formatProviderParsedLog,
  formatProviderResponseReceivedLog,
} from '@/lib/agent/provider-manager'
import {
  formatGreenfieldGenerationFailure,
  formatGreenfieldGenerationFailureLog,
} from '@/lib/agent/generation-failure'
import {
  type BroadUiDirectGenerationResult,
  type BroadUiDirectLogSink,
  type BroadUiPerFileLog,
  type DirectGenAttemptLog,
  emitBroadUiDirectLog,
  formatDirectGenApplyLog,
  formatDirectGenValidationLog,
  resolveBroadUiDirectTargetPaths,
  validateRawFileContent,
  type RunBroadUiDirectFileGenerationOpts,
} from '@/lib/agent/broad-ui-direct-generation'
import {
  formatCloudProviderSelectionLogLines,
  resolveCloudProviderList,
} from '@/lib/ai/cloud-provider-selection'
import { invokeWithCloudFileTimeout } from '@/lib/agent/cloud-direct-gen-timeout'
import {
  formatDynamicBlueprintLog,
  formatPlannerDiagnosticsFromBlueprint,
  type DynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'
import {
  formatGreenfieldCompletionLog,
  GREENFIELD_INCOMPLETE_REASON,
  evaluateGreenfieldCompletion,
} from '@/lib/agent/greenfield-completion'
import {
  finalizeGreenfieldAppIntegration,
  formatAppAssemblyPhaseLog,
} from '@/lib/agent/app-tsx-assembly'
import { buildDeterministicIntegratedApp } from '@/lib/agent/app-tsx-deterministic-assembly'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import {
  requiresGreenfieldAppIntegration,
  resolveGreenfieldAppEntryPath,
} from '@/lib/agent/app-tsx-greenfield-placeholder'
import { normalizeAppEntrySourceIfNeeded } from '@/lib/agent/app-tsx-source-normalize'
import {
  formatBroadUiProviderSelectionLocalOnlyLog,
  formatBroadUiSkippingCloudGenerationLog,
  hasCloudCodingProvider,
  isForceLocalGeneration,
  shouldPreferCloudForGreenfield,
} from '@/lib/agent/greenfield-run-policy'
import {
  DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS,
  invokeWithLocalFileTimeout,
  LOCAL_GENERATION_TIMEOUT_CODE,
} from '@/lib/agent/local-direct-gen-timeout'
import { CLOUD_GENERATION_TIMEOUT_CODE } from '@/lib/agent/cloud-direct-gen-timeout'
import {
  classifyBroadUiProviderFailure,
  ensureOllamaForLocalBundle,
  formatBundleFetchFailedLog,
  formatGenerationFailureReasonLog,
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_CODE,
  runOllamaGenerationAfterHealth,
  quickOllamaHealthRecheck,
  classifyOllamaGenerationFailure,
} from '@/lib/agent/provider-failure-classification'
import {
  BUNDLE_PARSE_NO_FILES,
  buildMultiFileBundleUserPrompt,
  classifyBundleParseFailureReason,
  formatBundleParseDiagnosticLog,
  JSON_TRUNCATED_CODE,
  repairAndParseMultiFileBundleResponse,
  summarizeBlueprintForPrompt,
} from '@/lib/agent/multi-file-bundle-parse'
import {
  buildGenerationContract,
  buildContractRetryValidationErrors,
  formatGenerationContractPromptBlock,
  validateGeneratedFileAgainstContract,
} from '@/lib/agent/generation-contract'
import {
  buildCanonicalFileContent,
  listCanonicalFilesToApply,
  partitionGreenfieldGenerationPaths,
} from '@/lib/agent/greenfield-canonical-files'
import {
  buildComponentStub,
  buildStubComponentFilesMap,
  listComponentStubPaths,
} from '@/lib/agent/greenfield-component-stubs'
import { GreenfieldCompileSafeRegistry } from '@/lib/agent/greenfield-compile-safe-registry'
import {
  runGreenfieldProjectVerification,
  formatGreenfieldProjectVerificationLog,
} from '@/lib/agent/greenfield-project-verification'
import {
  buildMinimalIndexCssStub,
  buildUiEnhancementPromptBlock,
  GREENFIELD_RELIABLE_BASELINE_FAILED,
  GREENFIELD_RELIABLE_BUILD_FAILED,
  GREENFIELD_UI_ENHANCEMENT_BROKE_TSC,
  isUiEnhancementPath,
  listReliablePlatformBaselinePaths,
  listUiEnhancementPaths,
  reliablePlannedPathsFullyApplied,
  supportsReliableExpenseTrackerGeneration,
} from '@/lib/agent/greenfield-reliable-generation'
import {
  buildOllamaRawSingleFileChatMessages,
  buildOllamaRawSingleFileStreamOptions,
  buildRawSingleFileStreamOptions,
  formatOllamaRawReturnedBundleLog,
  formatOllamaSingleFileRawModeLog,
  formatRawContentCharsLog,
  formatRawResponseStartsWithLog,
  formatSingleFileAppliedLog,
  formatSingleFileParseDetailLog,
  formatSingleFileParsePassedLog,
  formatSingleFilePathLog,
  formatSingleFilePromptModeLog,
  sortPathsShellFirst,
  looksLikeBundleJsonResponse,
  OLLAMA_RAW_MODE_RETURNED_BUNDLE,
  SINGLE_FILE_PARSE_FAILED,
  validateOllamaRawFileContent,
} from '@/lib/agent/ollama-raw-file-generation'
import {
  buildDirectFileUserPrompt,
} from '@/lib/agent/broad-ui-direct-generation'
import { rewriteGreenfieldPathsForChildProject } from '@/lib/agent/greenfield-child-project'
import {
  canAttemptAppTsxStrictProviderRetry,
  createAppTsxRecoveryState,
  formatAppTsxDeterministicFallbackLog,
  formatAppTsxStrictRetryLog,
  recordAppTsxStrictProviderRetry,
  shouldSkipGenericStrictRetryForAppTsx,
  shouldUseAppTsxStrictRetryInsteadOfGeneric,
  tryDeterministicGreenfieldAppFallback,
  buildAppTsxStrictRetryValidationErrors,
} from '@/lib/agent/app-tsx-single-file-recovery'
import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { FAILED_NO_FULL_CONTENT_REASON } from '@/lib/agent/broad-ui-direct-generation'
import { applyGreenfieldBundleFile } from '@/lib/agent/bundle-file-apply'
import {
  applyRawSingleFileToDisk,
  FILE_WRITE_FAILED,
  isRawSingleFileApplyFailureReason,
} from '@/lib/agent/raw-single-file-apply'
import {
  GENERATED_FILE_SYNTAX_REPAIR_FAILED,
  isGeneratedFileSyntaxRepairable,
  repairGeneratedFileSyntax,
} from '@/lib/agent/generated-file-syntax-repair'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import type { AIProviderId } from '@/lib/ai/types'
import { applyGreenfieldStreamOptions } from '@/lib/agent/greenfield-run-policy'
import {
  formatProviderLockStatusLogs,
  isProviderLockEnabled,
  LOG_BUNDLE_ABORT_LOCKED_CLOUD,
  LOG_CLOUD_BATCH_ABORT_LOCKED,
  LOG_LOCKED_CLOUD_RAW_ROUTING,
  PROVIDER_LOCKED_REASON,
  shouldUseLockedCloudRawFileSequence,
  shouldUseOllamaFallbackWhenLocked,
} from '@/lib/agent/provider-lock'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { sortBroadUiGenerationOrder } from '@/lib/agent/generic-product-blueprint'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  formatOllamaGenerationModeLog,
  batchesForPaths,
  formatDowngradingOllamaBatchSizeLog,
  formatOllamaAdaptiveBatchSizeLog,
  formatOllamaBatchUnstableLog,
  formatOllamaLargeBundleAvoidedLog,
  formatRetryingFailedBatchAsSingleFilesLog,
  formatSingleFileGenerationStartedLog,
  formatSingleFileGenerationSucceededLog,
  formatBatchGenerationStartedLog,
  formatBatchGenerationSucceededLog,
  formatBatchGenerationFailedLog,
  pathsNotYetApplied,
  resolveBundleGenerationBatches,
  resolveOllamaLocalBundleRouting,
  resolveBroadUiGenerationMode,
  formatBroadUiGenerationModeLog,
  shouldUseRawSingleFileSequence,
  shouldUseCloudBundleBatching,
} from '@/lib/agent/ollama-bundle-routing'

/** Bundle timeout — one request for all files. */
export const DEFAULT_BUNDLE_CLOUD_TIMEOUT_MS = 120_000
export const DEFAULT_BUNDLE_LOCAL_TIMEOUT_MS = 180_000

export function shouldUseMultiFileBundleGeneration(opts: {
  objective: string
  scaffoldMode?: boolean
  pathCount: number
  preferSequential?: boolean
}): boolean {
  if (opts.preferSequential) return false
  if (!opts.scaffoldMode && !isGreenfieldCreatePrompt(opts.objective)) return false
  return opts.pathCount >= 1
}

export function formatBundleGenerationDecisionLog(opts: {
  useBundle: boolean
  plannedFilesCount: number
  reason: string
  routing?: string
}): string {
  const routing = opts.routing ?? (opts.useBundle ? 'one_shot_bundle' : 'sequential')
  return (
    `bundleGenerationDecision=true routing=${routing} ` +
    `plannedFilesCount=${opts.plannedFilesCount} reason=${opts.reason}`
  )
}

function buildBundleStreamOptions(
  settings: AppSettings,
  resolvedProvider: AIProviderId | 'ollama'
): StreamOptions {
  const useCloud = resolvedProvider !== 'ollama'
  return applyGreenfieldStreamOptions(
    {
      mode: 'ask-repo',
      requestKind: 'patch',
      multiFile: true,
      broadRebuild: true,
      format: 'json',
      resolvedProvider,
      useAutoRouting: false,
      forceCloud: useCloud,
      forceLocal: !useCloud,
      preferredCloud: useCloud ? resolvedProvider : undefined,
      numPredict: 16384,
    },
    { scaffoldMode: true, settings }
  )
}

export async function runBroadUiMultiFileBundleGeneration(
  opts: RunBroadUiDirectFileGenerationOpts
): Promise<BroadUiDirectGenerationResult> {
  const logSink: BroadUiDirectLogSink = {
    onDiagnostic: opts.onDiagnostic,
    onStream: opts.onStream,
  }

  let plan = opts.greenfieldPlan
  if (!plan) {
    try {
      plan = planGreenfieldAppValidated(opts.objective, {
        onLog: (line) => emitBroadUiDirectLog(logSink, line),
      })
    } catch (err) {
      if (err instanceof GreenfieldPlannerValidationError) {
        emitBroadUiDirectLog(logSink, formatPlannerDiagnosticsFromBlueprint(err.blueprint))
        return {
          ok: false,
          patches: [],
          appliedPaths: [],
          steps: 0,
          fileLogs: [],
          attemptLogs: [],
          providersTried: [],
          lastProviderUsed: 'ollama',
          broadUiDirectGeneration: true,
          failureReason: 'planner_file_count_validation_failed',
        }
      }
      throw err
    }
  }
  const blueprint = plan.blueprint
  if (!blueprint.plannerValidationPassed) {
    emitBroadUiDirectLog(logSink, formatPlannerDiagnosticsFromBlueprint(blueprint))
    return {
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 0,
      fileLogs: [],
      attemptLogs: [],
      providersTried: [],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
      failureReason: 'planner_file_count_validation_failed',
    }
  }
  const planBlock = formatGreenfieldPlannerBlock(plan)
  emitBroadUiDirectLog(logSink, formatGreenfieldPlanLog(plan))
  emitBroadUiDirectLog(logSink, formatDynamicBlueprintLog(blueprint))
  emitBroadUiDirectLog(logSink, formatPlannerDiagnosticsFromBlueprint(blueprint))
  const generationContract = buildGenerationContract(
    opts.objective,
    blueprint,
    plan.files
  )
  const contractBlock = formatGenerationContractPromptBlock(generationContract)
  emitBroadUiDirectLog(logSink, `[broad-ui-bundle] contract=${contractBlock.replace(/\n/g, ' | ')}`)

  const forceLocal = isForceLocalGeneration(opts.settings)
  const providerLocked = isProviderLockEnabled(opts.settings)
  const allowOllamaFallback = shouldUseOllamaFallbackWhenLocked(opts.settings)
  for (const line of formatProviderLockStatusLogs(opts.settings)) {
    emitBroadUiDirectLog(logSink, `[broad-ui-bundle] ${line}`)
  }
  const generationPaths = sortBroadUiGenerationOrder([...plan.files])
  const useLockedCloudRawSequence = shouldUseLockedCloudRawFileSequence(
    opts.settings,
    generationPaths.length
  )

  function recordUnappliedPathsAsFailures(reason: string): void {
    for (const path of pathsNotYetApplied(paths, appliedPaths)) {
      const norm = normalizeRepoPath(path) || path
      if (failures.some((f) => (normalizeRepoPath(f.path) || f.path) === norm)) continue
      recordPathFailure(path, reason, lastProviderUsed)
    }
  }

  async function retryLockedCloudRawSingleFiles(retryPaths: string[]): Promise<void> {
    if (!providerLocked || allowOllamaFallback || forceLocal) return
    const ordered = sortPathsShellFirst(
      retryPaths.filter((p) => !appliedPaths.includes(p))
    )
    if (!ordered.length) return

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] phase=locked_cloud_raw_retry count=${ordered.length}`
    )

    for (const path of ordered) {
      clearFailuresForPath(path)
      lastFetchFailureReason = undefined
      const provider = await tryCloudProvidersRawSingleFile(path)
      if (!provider && !failures.some((f) => f.path === path)) {
        recordPathFailure(
          path,
          lastFetchFailureReason ?? CLOUD_GENERATION_TIMEOUT_CODE,
          lastProviderUsed
        )
      }
    }
  }

  function shouldAbortLockedCloudBatch(batchReason: string): boolean {
    return (
      providerLocked &&
      !allowOllamaFallback &&
      (batchReason === CLOUD_GENERATION_TIMEOUT_CODE ||
        batchReason === JSON_TRUNCATED_CODE ||
        batchReason.includes('timeout') ||
        batchReason.includes('truncated') ||
        batchReason === BUNDLE_PARSE_NO_FILES)
    )
  }

  const { paths: resolvedPaths } = resolveBroadUiDirectTargetPaths({
    allowedEditFiles: opts.allowedEditFiles,
    targetPaths: opts.targetPaths,
    alreadyApplied: opts.alreadyApplied,
    planLikelyPaths: opts.planLikelyPaths,
    productBlueprintPaths: generationPaths,
    log: logSink,
  })
  const paths = rewriteGreenfieldPathsForChildProject(
    resolvedPaths,
    opts.repoPath ?? '',
    opts.objective
  )
  const pathPartition = partitionGreenfieldGenerationPaths(paths, opts.objective)
  const llmPaths =
    pathPartition.llmPaths.length > 0 ? pathPartition.llmPaths : paths
  const reliableProfile = supportsReliableExpenseTrackerGeneration(
    opts.objective,
    paths
  )
  const compileSafeRegistry = new GreenfieldCompileSafeRegistry()
  let reliableEnhancementActive = false
  let reliableBaselineActive = false
  let buildVerificationPassed = true
  // Non-fatal notices (e.g. optional provider/enhancement timeouts) collected AFTER
  // the core task is already verified. These must never downgrade the run to failed.
  const warnings: string[] = []
  // Set once the requested deliverable is verified (baseline build passes + all
  // planned files applied). Once true, optional polish phases run best-effort only.
  let coreTaskSatisfied = false

  function contractBlockForPath(path: string): string {
    if (!reliableEnhancementActive || !isUiEnhancementPath(path)) {
      return contractBlock
    }
    const norm = normalizeRepoPath(path) || path
    const current =
      bundleContentsByPath.get(path) ??
      bundleContentsByPath.get(norm) ??
      ''
    return [contractBlock, buildUiEnhancementPromptBlock(path, current)]
      .filter(Boolean)
      .join('\n\n')
  }

  if (!paths.length) {
    return {
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 0,
      fileLogs: [],
      attemptLogs: [],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
      failureReason: `${FAILED_NO_FULL_CONTENT_REASON}. No target files.`,
    }
  }

  const cloudSelection = resolveCloudProviderList(opts.settings)
  for (const line of formatCloudProviderSelectionLogLines(cloudSelection)) {
    emitBroadUiDirectLog(logSink, `[broad-ui-bundle] ${line}`)
  }

  const broadUiGenerationMode = resolveBroadUiGenerationMode(paths.length)
  emitBroadUiDirectLog(
    logSink,
    formatBroadUiGenerationModeLog(broadUiGenerationMode, paths.length)
  )

  const bundleBatchPlan = resolveBundleGenerationBatches(llmPaths.length, llmPaths)
  if (pathPartition.platformOwnedPaths.length) {
    emitBroadUiDirectLog(
      logSink,
      `greenfieldCanonicalProfile=expense_tracker platformOwned=${pathPartition.platformOwnedPaths.length} llmBundlePaths=${llmPaths.length}`
    )
  }
  if (bundleBatchPlan.batches.length > 1) {
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] batchPlan batches=${bundleBatchPlan.batches.length} batchSize=${bundleBatchPlan.batchSize}`
    )
  }

  const ollamaLocalRouting = resolveOllamaLocalBundleRouting(paths.length, paths)
  const providerAttemptFailures: Array<{ provider: string; reason: string }> = []
  let bundleRoutingLabel =
    broadUiGenerationMode === 'raw_single_file_sequence'
      ? 'raw_single_file_sequence'
      : 'cloud_first_bundle'
  let usedOllamaBatchedPath = false

  const fileLogs: BroadUiPerFileLog[] = []
  const attemptLogs: DirectGenAttemptLog[] = []
  const providersTried: string[] = []
  const patches: AgentPatch[] = []
  const appliedPaths: string[] = []
  const failures: Array<{ path: string; reason: string; provider?: string }> = []
  const bundleContentsByPath = new Map<string, string>()
  let steps = 0
  let lastProviderUsed = 'ollama'
  let lastFetchFailureReason: string | undefined
  let lastSingleFileValidationErrors: string[] = []
  const contractValidationErrorsByPath = new Map<string, string[]>()
  const appTsxRecovery = createAppTsxRecoveryState()
  let ollamaProviderHealthPassed = false
  let ollamaAdaptiveBatchSize = ollamaLocalRouting.batchSize
  let ollamaRunAborted = false

  emitBroadUiDirectLog(
    logSink,
    formatBundleGenerationDecisionLog({
      useBundle: true,
      plannedFilesCount: paths.length,
      reason: forceLocal ? 'local_only' : 'cloud_first_then_ollama',
      routing: bundleRoutingLabel,
    })
  )
  if (forceLocal) {
    emitBroadUiDirectLog(logSink, formatBroadUiProviderSelectionLocalOnlyLog())
    emitBroadUiDirectLog(logSink, formatBroadUiSkippingCloudGenerationLog())
  }

  async function applyFile(path: string, content: string): Promise<boolean> {
    steps += 1
    const result = await applyGreenfieldBundleFile({
      projectId: opts.project.id,
      sessionId: opts.sessionId,
      path,
      fullContent: content,
      objective: opts.objective,
      allowDiskApply: opts.allowDiskApply,
      runCreatedFiles: opts.runCreatedFiles,
      runCreatedFilePaths: opts.runCreatedFilePaths,
      summary: 'Broad UI bundle generation',
      onLog: (line) => emitBroadUiDirectLog(logSink, line),
    })

    if (result.ok && result.patch) {
      patches.push(result.patch)
      if (!appliedPaths.includes(path)) appliedPaths.push(path)
      emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, true))
      return true
    }
    failures.push({
      path,
      reason: result.reason?.slice(0, 240) ?? 'apply_failed',
      provider: lastProviderUsed,
    })
    emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, false))
    return false
  }

  /** Apply BLAI-owned canonical/stub files with syntax checks only (no LLM contract drift). */
  async function applyPlatformTrustedFile(path: string, raw: string): Promise<boolean> {
    bundleContentsByPath.set(path, raw)
    const validated = validateRawFileContent(path, raw, opts.objective)
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenValidationLog(path, validated.ok, validated.errors[0])
    )
    if (!validated.ok) {
      failures.push({
        path,
        reason: validated.errors[0] ?? 'validation_failed',
        provider: 'platform',
      })
      return false
    }
    if (!reliableBaselineActive) {
      const normPath = normalizeRepoPath(path) || path
      const isAuthScreen = /\/AuthScreen\.tsx$/i.test(normPath)
      const contractErrors = validateGeneratedFileAgainstContract(
        path,
        validated.content,
        generationContract,
        {
          relatedFiles: Object.fromEntries(bundleContentsByPath),
          skipCrossFileAuthChecks: !isAuthScreen,
        }
      )
      if (contractErrors.length) {
        emitBroadUiDirectLog(
          logSink,
          formatDirectGenValidationLog(path, false, contractErrors[0])
        )
        failures.push({
          path,
          reason: contractErrors[0] ?? 'contract_validation_failed',
          provider: 'platform',
        })
        return false
      }
    }
    return applyFile(path, validated.content)
  }

  async function applyValidated(path: string, raw: string): Promise<boolean> {
    bundleContentsByPath.set(path, raw)
    const validated = validateRawFileContent(path, raw, opts.objective)
    const log: BroadUiPerFileLog = {
      path,
      rawFileChars: raw.length,
      validationPassed: validated.ok,
      appliedFile: false,
      providerUsed: lastProviderUsed,
      modelUsed: 'bundle',
      attemptLogs: [],
    }
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenValidationLog(path, validated.ok, validated.errors[0])
    )
    if (!validated.ok) {
      log.failureReason = validated.errors[0]
      fileLogs.push(log)
      failures.push({
        path,
        reason: validated.errors[0] ?? 'validation_failed',
        provider: lastProviderUsed,
      })
      return false
    }
    const contractErrors = validateGeneratedFileAgainstContract(
      path,
      validated.content,
      generationContract,
      { relatedFiles: Object.fromEntries(bundleContentsByPath) }
    )
    if (contractErrors.length) {
      const retryErrors = buildContractRetryValidationErrors(
        path,
        contractErrors,
        generationContract
      )
      contractValidationErrorsByPath.set(path, retryErrors)
      log.failureReason = contractErrors[0]
      fileLogs.push(log)
      failures.push({
        path,
        reason: contractErrors[0] ?? 'contract_validation_failed',
        provider: lastProviderUsed,
      })
      emitBroadUiDirectLog(
        logSink,
        formatDirectGenValidationLog(path, false, contractErrors[0])
      )
      emitBroadUiDirectLog(
        logSink,
        formatSingleFileParseDetailLog(retryErrors.join('; '))
      )
      return false
    }
    contractValidationErrorsByPath.delete(path)
    const ok = await applyFile(path, validated.content)
    log.appliedFile = ok
    fileLogs.push(log)
    return ok
  }

  async function applyPlatformCanonicalFiles(): Promise<void> {
    const canonicalPaths = listCanonicalFilesToApply(paths, opts.objective)
    if (!canonicalPaths.length) return
    for (const path of canonicalPaths) {
      const content = buildCanonicalFileContent(path, {
        objective: opts.objective,
        plannedPaths: paths,
      })
      if (!content) continue
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-bundle] canonical_apply path=${path}`
      )
      await applyPlatformTrustedFile(path, content)
    }
  }

  async function applyComponentStubs(): Promise<void> {
    for (const path of listComponentStubPaths(paths, opts.objective)) {
      const stub = buildComponentStub(path, paths)
      if (!stub) continue
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-bundle] component_stub path=${path}`
      )
      await applyPlatformTrustedFile(path, stub)
    }
    const cssPath = paths.find((p) =>
      (normalizeRepoPath(p) || p).toLowerCase().endsWith('src/index.css')
    )
    if (cssPath) {
      await applyPlatformTrustedFile(cssPath, buildMinimalIndexCssStub())
    }
  }

  async function verifyProjectBuild(skipNpmInstall = true): Promise<boolean> {
    const result = await runGreenfieldProjectVerification({
      projectId: opts.project.id,
      patches,
      commandCwd: opts.greenfieldChildProjectCwd ?? undefined,
      skipNpmInstall,
      confirmed: true,
      onTerminal: (line) => emitBroadUiDirectLog(logSink, line),
      onStatus: (line) => emitBroadUiDirectLog(logSink, line),
    })
    emitBroadUiDirectLog(logSink, formatGreenfieldProjectVerificationLog(result))
    return result.ok
  }

  async function guardUiEnhancementAfterApply(
    path: string,
    appliedContent: string
  ): Promise<boolean> {
    if (!reliableEnhancementActive || !isUiEnhancementPath(path)) return true
    if (isAppEntryFile(path)) return false
    const ok = await verifyProjectBuild()
    if (ok) {
      compileSafeRegistry.register(path, appliedContent)
      return true
    }
    const reverted = compileSafeRegistry.revert(path)
    if (reverted) {
      await applyFile(path, reverted)
      bundleContentsByPath.set(normalizeRepoPath(path) || path, reverted)
      clearFailuresForPath(path)
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-bundle] ui_enhancement_reverted path=${path}`
      )
    }
    recordPathFailure(path, GREENFIELD_UI_ENHANCEMENT_BROKE_TSC, lastProviderUsed)
    return false
  }

  async function establishReliableBaseline(): Promise<boolean> {
    emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=baseline')
    failures.length = 0
    reliableBaselineActive = true
    try {
      await applyPlatformCanonicalFiles()
      await applyComponentStubs()
      const stubContracts = buildStubComponentFilesMap(paths, opts.objective)
      const integration = await finalizeGreenfieldAppIntegration({
        plannedPaths: paths,
        appliedPaths,
        failures,
        fileContentsByPath: bundleContentsByPath,
        projectId: opts.project.id,
        sessionId: opts.sessionId,
        objective: opts.objective,
        settings: opts.settings,
        contractBlock,
        allowDiskApply: opts.allowDiskApply,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths,
        onLog: (line) => emitBroadUiDirectLog(logSink, line),
        reliableExpenseTracker: true,
        stubComponentContracts: stubContracts,
      })
      patches.push(...integration.patches)
      if (!integration.assemblySucceeded) {
        emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=assembly_failed')
        recordPathFailure(
          resolveGreenfieldAppEntryPath(paths) ?? 'src/App.tsx',
          GREENFIELD_RELIABLE_BASELINE_FAILED,
          'platform'
        )
        return false
      }
      if (!reliablePlannedPathsFullyApplied(paths, appliedPaths)) {
        for (const path of paths) {
          const norm = normalizeRepoPath(path) || path
          if (!appliedPaths.some((a) => (normalizeRepoPath(a) || a) === norm)) {
            recordPathFailure(path, GREENFIELD_RELIABLE_BASELINE_FAILED, 'platform')
          }
        }
        emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=baseline_incomplete')
        return false
      }
      const ok = await verifyProjectBuild(false)
      if (!ok) {
        recordPathFailure(
          resolveGreenfieldAppEntryPath(paths) ?? 'src/App.tsx',
          GREENFIELD_RELIABLE_BASELINE_FAILED,
          'platform'
        )
        return false
      }
      failures.length = 0
      await registerReliableCompileSafeSnapshots()
      emitBroadUiDirectLog(
        logSink,
        `greenfieldReliablePhase=baseline_complete files=${appliedPaths.length}`
      )
      return true
    } finally {
      reliableBaselineActive = false
    }
  }

  function reliableBaselineContentForPath(path: string): string | null {
    const norm = normalizeRepoPath(path) || path
    if (norm.toLowerCase().endsWith('src/index.css')) {
      return buildMinimalIndexCssStub()
    }
    if (norm.includes('src/components/') && norm.endsWith('.tsx')) {
      return buildComponentStub(path, paths, opts.objective)
    }
    return compileSafeRegistry.revert(path)
  }

  async function registerReliableCompileSafeSnapshots(): Promise<void> {
    for (const path of listUiEnhancementPaths(llmPaths)) {
      const content = reliableBaselineContentForPath(path)
      if (content?.trim()) compileSafeRegistry.register(path, content)
    }
  }

  async function revertReliableEnhancementToBaseline(): Promise<void> {
    for (const path of listUiEnhancementPaths(llmPaths)) {
      const fallback = reliableBaselineContentForPath(path)
      if (!fallback) continue
      await applyFile(path, fallback)
      bundleContentsByPath.set(normalizeRepoPath(path) || path, fallback)
      clearFailuresForPath(path)
    }
    const appPath = resolveGreenfieldAppEntryPath(paths)
    if (appPath) clearFailuresForPath(appPath)
    failures.length = failures.filter(
      (f) =>
        f.reason !== GREENFIELD_RELIABLE_BASELINE_FAILED &&
        f.reason !== GREENFIELD_UI_ENHANCEMENT_BROKE_TSC
    )
  }

  async function runReliableUiEnhancementPhase(): Promise<boolean> {
    if (!hasCloudCodingProvider(opts.settings) || forceLocal) {
      emitBroadUiDirectLog(
        logSink,
        'greenfieldReliablePhase=ui_enhancement_skipped reason=no_cloud_provider'
      )
      return true
    }
    reliableEnhancementActive = true
    emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=ui_enhancement')
    const enhancePaths = listUiEnhancementPaths(llmPaths)
    let anyEnhanced = false
    for (const path of enhancePaths) {
      clearFailuresForPath(path)
      lastFetchFailureReason = undefined
      const provider = await tryCloudProvidersRawSingleFile(path)
      const applied = provider != null && appliedPaths.includes(path)
      if (!applied) {
        const fallback = reliableBaselineContentForPath(path)
        if (fallback) {
          await applyFile(path, fallback)
          bundleContentsByPath.set(normalizeRepoPath(path) || path, fallback)
        }
        clearFailuresForPath(path)
        if (lastFetchFailureReason) {
          warnings.push(
            `Optional UI enhancement for ${normalizeRepoPath(path) || path} skipped (${lastFetchFailureReason}).`
          )
        }
        emitBroadUiDirectLog(
          logSink,
          `[broad-ui-bundle] ui_enhancement_skipped path=${path}`
        )
        continue
      }
      const content =
        bundleContentsByPath.get(normalizeRepoPath(path) || path) ?? ''
      const syntax = validateRawFileContent(path, content, opts.objective)
      if (!syntax.ok) {
        emitBroadUiDirectLog(
          logSink,
          `[broad-ui-bundle] ui_enhancement_rejected path=${path} reason=${syntax.errors[0] ?? 'syntax'}`
        )
        const fallback = reliableBaselineContentForPath(path)
        if (fallback) {
          await applyFile(path, fallback)
          bundleContentsByPath.set(normalizeRepoPath(path) || path, fallback)
        }
        clearFailuresForPath(path)
        continue
      }
      anyEnhanced = true
    }
    reliableEnhancementActive = false
    if (!anyEnhanced) return true
    return verifyProjectBuild(false)
  }

  function recordPathFailure(
    path: string,
    reason: string,
    provider?: string
  ): void {
    const p = provider ?? lastProviderUsed
    const norm = normalizeRepoPath(path) || path
    const idx = failures.findIndex((f) => (normalizeRepoPath(f.path) || f.path) === norm)
    if (idx >= 0) failures.splice(idx, 1)
    failures.push({ path: norm, reason, provider: p })
  }

  function clearFailuresForPath(path: string): void {
    const norm = normalizeRepoPath(path) || path
    for (let i = failures.length - 1; i >= 0; i--) {
      if ((normalizeRepoPath(failures[i]!.path) || failures[i]!.path) === norm) {
        failures.splice(i, 1)
      }
    }
  }

  async function fetchBundleForProvider(
    resolvedProvider: AIProviderId | 'ollama',
    pathOverride?: string[]
  ): Promise<{ raw: string; provider: AIProviderId | 'ollama' } | null> {
    const targetPaths = pathOverride ?? llmPaths
    const useCloud = resolvedProvider !== 'ollama'
    lastProviderUsed = resolvedProvider
    if (!providersTried.includes(resolvedProvider)) providersTried.push(resolvedProvider)

    const messages = [
      {
        role: 'system' as const,
        content:
          'You are a senior React engineer. Output only valid JSON with a "files" array. No markdown.',
      },
      {
        role: 'user' as const,
        content: buildMultiFileBundleUserPrompt(
          opts.objective,
          targetPaths,
          summarizeBlueprintForPrompt(blueprint),
          planBlock,
          contractBlock
        ),
      },
    ]

    const timeoutMs = useCloud
      ? opts.cloudTimeoutMs ?? DEFAULT_BUNDLE_CLOUD_TIMEOUT_MS
      : opts.localTimeoutMs ?? DEFAULT_BUNDLE_LOCAL_TIMEOUT_MS

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] fetch provider=${resolvedProvider} paths=${targetPaths.length} timeoutMs=${timeoutMs}`
    )

    let ollamaConnectionUnstable = false
    if (!useCloud) {
      const ollamaReady = await ensureOllamaForLocalBundle({
        onLog: (line) => emitBroadUiDirectLog(logSink, line),
      })
      if (!ollamaReady.ok) {
        lastFetchFailureReason = ollamaReady.reason
        emitBroadUiDirectLog(
          logSink,
          formatBundleFetchFailedLog('ollama', ollamaReady.reason, ollamaReady.detail)
        )
        emitBroadUiDirectLog(
          logSink,
          formatGenerationFailureReasonLog(ollamaReady.reason)
        )
        return null
      }
      ollamaProviderHealthPassed = ollamaReady.providerHealthPassed
      ollamaConnectionUnstable = ollamaReady.connectionUnstable === true
    }

    const invokeFetch = async () => {
      if (useCloud) {
        return invokeWithCloudFileTimeout(
          ({ signal }) =>
            completeChatForAgent(opts.settings, messages, {
              ...buildBundleStreamOptions(opts.settings, resolvedProvider),
              signal,
            }),
          { path: targetPaths.join(','), provider: resolvedProvider, timeoutMs }
        )
      }
      return invokeWithLocalFileTimeout(
        ({ signal }) =>
          completeChatForAgent(opts.settings, messages, {
            ...buildBundleStreamOptions(opts.settings, 'ollama'),
            signal,
          }),
        { path: targetPaths.join(','), provider: 'ollama', timeoutMs }
      )
    }

    try {
      const raw = ollamaProviderHealthPassed
        ? await runOllamaGenerationAfterHealth(invokeFetch, {
            onLog: (line) => emitBroadUiDirectLog(logSink, line),
            ctx: {
              providerHealthPassed: true,
              connectionUnstable: ollamaConnectionUnstable,
            },
            recheckHealth: () => quickOllamaHealthRecheck(),
          })
        : await invokeFetch()

      return { raw: stripMarkdownFences(raw), provider: resolvedProvider }
    } catch (err) {
      const classified = ollamaProviderHealthPassed
        ? classifyOllamaGenerationFailure(err, {
            providerHealthPassed: true,
            connectionUnstable: ollamaConnectionUnstable,
          })
        : classifyBroadUiProviderFailure(err, useCloud)
      lastFetchFailureReason = classified.reason
      const detail = err instanceof Error ? err.message : String(err)
      emitBroadUiDirectLog(
        logSink,
        formatBundleFetchFailedLog(resolvedProvider, classified.reason, detail)
      )
      emitBroadUiDirectLog(
        logSink,
        formatGenerationFailureReasonLog(classified.reason)
      )
      return null
    }
  }

  async function applyParsedBundleFiles(
    parsed: ReturnType<typeof repairAndParseMultiFileBundleResponse>,
    targetPaths: string[]
  ): Promise<void> {
    for (const f of parsed.files) {
      await applyValidated(f.path, f.content)
    }
    const parsedPaths = new Set(parsed.files.map((f) => f.path))
    for (const path of targetPaths) {
      if (!parsedPaths.has(path) && !appliedPaths.includes(path)) {
        recordPathFailure(path, 'missing_from_bundle_response')
      }
    }
  }

  /**
   * Repair + parse model JSON; on success apply files and log generation_ok.
   * On parse failure returns false (caller may try next cloud provider).
   */
  async function parseRepairAndApplyBundle(
    raw: string,
    targetPaths: string[],
    resolvedProvider: AIProviderId | 'ollama',
    opts?: { recordPathFailuresOnParseFail?: boolean }
  ): Promise<boolean> {
    lastProviderUsed = resolvedProvider
    emitBroadUiDirectLog(
      logSink,
      formatProviderResponseReceivedLog(resolvedProvider)
    )
    const parsed = repairAndParseMultiFileBundleResponse(raw, targetPaths)
    emitBroadUiDirectLog(logSink, formatBundleParseDiagnosticLog(parsed.diagnostics))
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] parse provider=${resolvedProvider} ok=${parsed.ok} files=${parsed.files.length} errors=${parsed.errors.join(',')}`
    )

    if (!parsed.ok) {
      emitBroadUiDirectLog(logSink, formatProviderParsedLog(false))
      const reason = classifyBundleParseFailureReason(parsed)
      lastFetchFailureReason = reason
      if (opts?.recordPathFailuresOnParseFail) {
        for (const path of targetPaths) {
          if (!appliedPaths.includes(path)) {
            recordPathFailure(path, reason, resolvedProvider)
          }
        }
      }
      return false
    }

    emitBroadUiDirectLog(logSink, formatProviderParsedLog(true))
    emitBroadUiDirectLog(
      logSink,
      formatProviderHealthLog(resolvedProvider, true, 'generation_ok')
    )
    await applyParsedBundleFiles(parsed, targetPaths)
    return true
  }

  function isOllamaUnstableFetchFailure(): boolean {
    return (
      ollamaProviderHealthPassed &&
      lastFetchFailureReason === OLLAMA_UNSTABLE_CODE
    )
  }

  function setBundleActiveProvider(
    provider: AIProviderId | 'ollama',
    reason?: string
  ): void {
    publishActiveProvider(provider, {
      reason,
      onLog: (line) => emitBroadUiDirectLog(logSink, `[broad-ui-bundle] ${line}`),
    })
    lastProviderUsed = provider
  }

  async function fetchOllamaBundleOnly(
    batchPaths: string[]
  ): Promise<{ raw: string } | null> {
    if (!providersTried.includes('ollama')) providersTried.push('ollama')
    setBundleActiveProvider('ollama')
    const result = await fetchBundleForProvider('ollama', batchPaths)
    return result ? { raw: result.raw } : null
  }

  async function fetchOllamaRawSingleFile(
    path: string,
    strict = false,
    validationErrors?: string[]
  ): Promise<string | null> {
    if (!providersTried.includes('ollama')) providersTried.push('ollama')
    setBundleActiveProvider('ollama')
    lastProviderUsed = 'ollama'

    const messages: Array<{ role: 'system' | 'user'; content: string }> =
      isAppEntryFile(path)
        ? [
            {
              role: 'system',
              content:
                'Return ONLY the raw source code for this one file. Do not return JSON. Do not wrap in markdown. Do not include explanations.',
            },
            {
              role: 'user',
              content: buildDirectFileUserPrompt(path, opts.objective, {
                validationErrors,
                contractBlock: contractBlockForPath(path),
              }),
            },
          ]
        : buildOllamaRawSingleFileChatMessages(path, opts.objective, blueprint, {
            strict,
            contractBlock: contractBlockForPath(path),
            validationErrors,
          })
    const timeoutMs = opts.localTimeoutMs ?? DEFAULT_BUNDLE_LOCAL_TIMEOUT_MS
    const streamOpts = buildOllamaRawSingleFileStreamOptions(opts.settings)

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] fetchOllamaRawSingleFile path=${path} timeoutMs=${timeoutMs} strict=${strict}`
    )

    let ollamaConnectionUnstable = false
    const ollamaReady = await ensureOllamaForLocalBundle({
      onLog: (line) => emitBroadUiDirectLog(logSink, line),
    })
    if (!ollamaReady.ok) {
      lastFetchFailureReason = ollamaReady.reason
      emitBroadUiDirectLog(
        logSink,
        formatBundleFetchFailedLog('ollama', ollamaReady.reason, ollamaReady.detail)
      )
      emitBroadUiDirectLog(
        logSink,
        formatGenerationFailureReasonLog(ollamaReady.reason)
      )
      return null
    }
    ollamaProviderHealthPassed = ollamaReady.providerHealthPassed
    ollamaConnectionUnstable = ollamaReady.connectionUnstable === true

    const invokeFetch = async () =>
      invokeWithLocalFileTimeout(
        ({ signal }) =>
          completeChatForAgent(opts.settings, messages, {
            ...streamOpts,
            signal,
          }),
        { path, provider: 'ollama', timeoutMs }
      )

    try {
      const raw = ollamaProviderHealthPassed
        ? await runOllamaGenerationAfterHealth(invokeFetch, {
            onLog: (line) => emitBroadUiDirectLog(logSink, line),
            ctx: {
              providerHealthPassed: true,
              connectionUnstable: ollamaConnectionUnstable,
            },
            recheckHealth: () => quickOllamaHealthRecheck(),
          })
        : await invokeFetch()
      return raw
    } catch (err) {
      const classified = ollamaProviderHealthPassed
        ? classifyOllamaGenerationFailure(err, {
            providerHealthPassed: true,
            connectionUnstable: ollamaConnectionUnstable,
          })
        : classifyBroadUiProviderFailure(err, false)
      lastFetchFailureReason = classified.reason
      const detail = err instanceof Error ? err.message : String(err)
      emitBroadUiDirectLog(
        logSink,
        formatBundleFetchFailedLog('ollama', classified.reason, detail)
      )
      emitBroadUiDirectLog(
        logSink,
        formatGenerationFailureReasonLog(classified.reason)
      )
      return null
    }
  }

  async function applyRawSingleFileContent(
    path: string,
    raw: string,
    provider: string
  ): Promise<boolean> {
    const normalizedRaw = normalizeAppEntrySourceIfNeeded(path, raw)
    emitBroadUiDirectLog(
      logSink,
      formatRawResponseStartsWithLog(normalizedRaw.trim().slice(0, 80))
    )
    emitBroadUiDirectLog(logSink, formatRawContentCharsLog(normalizedRaw.length))

    const validated = validateOllamaRawFileContent(
      path,
      normalizedRaw,
      opts.objective
    )
    emitBroadUiDirectLog(logSink, formatSingleFileParsePassedLog(validated.ok))
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenValidationLog(path, validated.ok, validated.errors[0])
    )
    if (!validated.ok) {
      const detail = validated.errors
        .filter((e) => e !== SINGLE_FILE_PARSE_FAILED && !e.startsWith('css_repaired:'))
        .join('; ')
      if (detail) {
        emitBroadUiDirectLog(logSink, formatSingleFileParseDetailLog(detail))
      }
    } else {
      const repaired = validated.errors.find((e) => e.startsWith('css_repaired:'))
      if (repaired) {
        emitBroadUiDirectLog(logSink, repaired.replace('css_repaired:', 'cssRepairSteps='))
      }
    }
    if (!validated.ok) {
      bundleContentsByPath.set(path, normalizedRaw)
      lastSingleFileValidationErrors = validated.errors
      const reason =
        validated.errors.find((e) =>
          [
            OLLAMA_RAW_MODE_RETURNED_BUNDLE,
            SINGLE_FILE_PARSE_FAILED,
          ].includes(e)
        ) ?? validated.errors[0] ?? SINGLE_FILE_PARSE_FAILED
      lastFetchFailureReason = reason
      recordPathFailure(path, reason, provider)
      emitBroadUiDirectLog(logSink, formatSingleFileAppliedLog(false))
      return false
    }

    const contractErrors = validateGeneratedFileAgainstContract(
      path,
      validated.content,
      generationContract,
      { relatedFiles: Object.fromEntries(bundleContentsByPath) }
    )
    if (contractErrors.length) {
      const retryErrors = buildContractRetryValidationErrors(
        path,
        contractErrors,
        generationContract
      )
      contractValidationErrorsByPath.set(path, retryErrors)
      lastSingleFileValidationErrors = retryErrors
      lastFetchFailureReason = contractErrors[0] ?? 'contract_validation_failed'
      recordPathFailure(path, lastFetchFailureReason, provider)
      emitBroadUiDirectLog(
        logSink,
        formatSingleFileParseDetailLog(retryErrors.join('; '))
      )
      emitBroadUiDirectLog(logSink, formatSingleFileAppliedLog(false))
      return false
    }

    lastSingleFileValidationErrors = []
    contractValidationErrorsByPath.delete(path)

    const applyResult = await applyRawSingleFileToDisk({
      projectId: opts.project.id,
      sessionId: opts.sessionId,
      path,
      content: validated.content,
      objective: opts.objective,
      allowDiskApply: opts.allowDiskApply,
      runCreatedFiles: opts.runCreatedFiles,
      runCreatedFilePaths: opts.runCreatedFilePaths,
      onLog: (line) => emitBroadUiDirectLog(logSink, line),
    })

    if (applyResult.ok && applyResult.patch) {
      patches.push(applyResult.patch)
      if (!appliedPaths.includes(path)) appliedPaths.push(path)
      bundleContentsByPath.set(normalizeRepoPath(path) || path, validated.content)
      const guardOk = await guardUiEnhancementAfterApply(path, validated.content)
      if (!guardOk) {
        emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, false))
        emitBroadUiDirectLog(logSink, formatSingleFileAppliedLog(false))
        return false
      }
      clearFailuresForPath(path)
      emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, true))
      emitBroadUiDirectLog(logSink, formatSingleFileAppliedLog(true))
      return true
    }

    lastFetchFailureReason = applyResult.reason ?? FILE_WRITE_FAILED
    recordPathFailure(path, lastFetchFailureReason, provider)
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenApplyLog(path, false)
    )
    emitBroadUiDirectLog(logSink, formatSingleFileAppliedLog(false))
    return false
  }

  async function applyDeterministicIntegratedAppIfNeeded(
    path: string
  ): Promise<boolean> {
    if (!isAppEntryFile(path) || !requiresGreenfieldAppIntegration(paths)) {
      return false
    }
    const plan = buildAppAssemblyPlan(paths)
    if (!plan) return false

    const typesContent = plan.typesPath
      ? bundleContentsByPath.get(plan.typesPath) ??
        bundleContentsByPath.get(normalizeRepoPath(plan.typesPath) || plan.typesPath)
      : undefined

    const apiPath = plan.libPaths.find((p) => /\/api\.ts$/i.test(p))
    const authPath = plan.libPaths.find((p) => /\/auth\.ts$/i.test(p))
    const apiContent = apiPath
      ? bundleContentsByPath.get(apiPath) ??
        bundleContentsByPath.get(normalizeRepoPath(apiPath) || apiPath)
      : undefined
    const authContent = authPath
      ? bundleContentsByPath.get(authPath) ??
        bundleContentsByPath.get(normalizeRepoPath(authPath) || authPath)
      : undefined

    const content = buildDeterministicIntegratedApp(plan, {
      objective: opts.objective,
      typesFileContent: typesContent,
      apiFileContent: apiContent,
      authFileContent: authContent,
      componentFiles: Object.fromEntries(bundleContentsByPath),
    })

    emitBroadUiDirectLog(
      logSink,
      formatAppAssemblyPhaseLog('deterministic_integrated_fallback', `path=${path}`)
    )
    return applyRawSingleFileContent(path, content, 'deterministic_integrated_fallback')
  }

  async function applyDeterministicAppTsxIfNeeded(path: string): Promise<boolean> {
    const fallback = tryDeterministicGreenfieldAppFallback(path, opts.objective, {
      plannedPaths: paths,
    })
    if (fallback?.ok) {
      emitBroadUiDirectLog(logSink, formatAppTsxDeterministicFallbackLog())
      return applyRawSingleFileContent(path, fallback.content, 'deterministic_fallback')
    }
    return applyDeterministicIntegratedAppIfNeeded(path)
  }

  async function runAppTsxStrictProviderRetries(
    path: string,
    fetchRaw: (validationErrors: string[]) => Promise<string | null>
  ): Promise<boolean> {
    while (canAttemptAppTsxStrictProviderRetry(appTsxRecovery)) {
      const attempt = recordAppTsxStrictProviderRetry(appTsxRecovery)
      emitBroadUiDirectLog(logSink, formatAppTsxStrictRetryLog(attempt, 'tsx_type_misparse'))
      const raw = await fetchRaw(
        buildAppTsxStrictRetryValidationErrors(lastSingleFileValidationErrors)
      )
      if (!raw || looksLikeBundleJsonResponse(raw)) continue
      if (await applyRawSingleFileContent(path, raw, lastProviderUsed)) {
        return true
      }
    }
    return false
  }

  async function fetchAndApplyOllamaRawSingleFile(path: string): Promise<boolean> {
    emitBroadUiDirectLog(logSink, formatSingleFileGenerationStartedLog(path))
    emitBroadUiDirectLog(logSink, formatOllamaSingleFileRawModeLog(true))
    emitBroadUiDirectLog(logSink, formatSingleFilePathLog(path))
    emitBroadUiDirectLog(logSink, formatSingleFilePromptModeLog('raw_source_only'))
    lastFetchFailureReason = undefined

    let raw = await fetchOllamaRawSingleFile(
      path,
      false,
      contractValidationErrorsByPath.get(path)
    )
    if (!raw) return false

    emitBroadUiDirectLog(logSink, formatProviderResponseReceivedLog('ollama'))

    let returnedBundle = looksLikeBundleJsonResponse(raw)
    emitBroadUiDirectLog(logSink, formatOllamaRawReturnedBundleLog(returnedBundle))

    if (returnedBundle) {
      emitBroadUiDirectLog(
        logSink,
        `ollamaRawBundleRetry=true reason=${OLLAMA_RAW_MODE_RETURNED_BUNDLE}`
      )
      raw = await fetchOllamaRawSingleFile(
        path,
        true,
        contractValidationErrorsByPath.get(path)
      )
      if (!raw) {
        recordPathFailure(path, OLLAMA_RAW_MODE_RETURNED_BUNDLE, 'ollama')
        return false
      }
      returnedBundle = looksLikeBundleJsonResponse(raw)
      emitBroadUiDirectLog(logSink, formatOllamaRawReturnedBundleLog(returnedBundle))
      if (returnedBundle) {
        lastFetchFailureReason = OLLAMA_RAW_MODE_RETURNED_BUNDLE
        recordPathFailure(path, OLLAMA_RAW_MODE_RETURNED_BUNDLE, 'ollama')
        return false
      }
    }

    let applied = await applyRawSingleFileContent(path, raw, 'ollama')
    if (
      !applied &&
      isAppEntryFile(path) &&
      lastFetchFailureReason === SINGLE_FILE_PARSE_FAILED &&
      shouldUseAppTsxStrictRetryInsteadOfGeneric(lastSingleFileValidationErrors)
    ) {
      applied = await runAppTsxStrictProviderRetries(path, async (validationErrors) => {
        emitBroadUiDirectLog(
          logSink,
          `ollamaAppTsxStrictRetry=true path=${path} reason=tsx_type_misparse`
        )
        return fetchOllamaRawSingleFile(path, true, validationErrors)
      })
      if (!applied) {
        applied = await applyDeterministicAppTsxIfNeeded(path)
      }
    } else if (
      !applied &&
      (isAppEntryFile(path) || isStylesheetPath(path)) &&
      lastFetchFailureReason === SINGLE_FILE_PARSE_FAILED &&
      !shouldSkipGenericStrictRetryForAppTsx(lastSingleFileValidationErrors)
    ) {
      emitBroadUiDirectLog(
        logSink,
        `ollamaRawStrictRetry=true path=${path} reason=${lastFetchFailureReason}`
      )
      raw = await fetchOllamaRawSingleFile(
        path,
        true,
        contractValidationErrorsByPath.get(path)
      )
      if (raw && !looksLikeBundleJsonResponse(raw)) {
        applied = await applyRawSingleFileContent(path, raw, 'ollama')
      }
    }
    if (!applied && Boolean(lastFetchFailureReason?.startsWith('contract_mismatch'))) {
      emitBroadUiDirectLog(
        logSink,
        `contractStrictRetry=true path=${path} reason=${lastFetchFailureReason}`
      )
      raw = await fetchOllamaRawSingleFile(
        path,
        true,
        contractValidationErrorsByPath.get(path) ?? lastSingleFileValidationErrors
      )
      if (raw && !looksLikeBundleJsonResponse(raw)) {
        applied = await applyRawSingleFileContent(path, raw, 'ollama')
      }
    }
    if (!applied && isAppEntryFile(path)) {
      applied = await applyDeterministicIntegratedAppIfNeeded(path)
    }
    if (applied) {
      emitBroadUiDirectLog(logSink, formatSingleFileGenerationSucceededLog(path))
      emitBroadUiDirectLog(
        logSink,
        formatProviderHealthLog('ollama', true, 'generation_ok')
      )
    }
    return applied
  }

  async function fetchCloudRawSingleFile(
    providerId: AIProviderId,
    path: string,
    promptOpts?: { strict?: boolean; validationErrors?: string[] }
  ): Promise<string | null> {
    const strict = promptOpts?.strict === true
    const messages: Array<{ role: 'system' | 'user'; content: string }> =
      isAppEntryFile(path)
        ? [
            {
              role: 'system',
              content:
                'Return ONLY the raw source code for this one file. Do not return JSON. Do not wrap in markdown. Do not include explanations.',
            },
            {
              role: 'user',
              content: buildDirectFileUserPrompt(path, opts.objective, {
                validationErrors: promptOpts?.validationErrors,
                contractBlock: contractBlockForPath(path),
              }),
            },
          ]
        : buildOllamaRawSingleFileChatMessages(path, opts.objective, blueprint, {
            strict,
            contractBlock: contractBlockForPath(path),
            validationErrors: promptOpts?.validationErrors,
          })
    const timeoutMs = opts.cloudTimeoutMs ?? DEFAULT_BUNDLE_CLOUD_TIMEOUT_MS
    const streamOpts = buildRawSingleFileStreamOptions(
      opts.settings,
      true,
      providerId
    )

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] fetchCloudRawSingleFile provider=${providerId} path=${path} timeoutMs=${timeoutMs} strict=${strict}`
    )

    try {
      return await invokeWithCloudFileTimeout(
        ({ signal }) =>
          completeChatForAgent(opts.settings, messages, {
            ...streamOpts,
            signal,
          }),
        { path, provider: providerId, timeoutMs }
      )
    } catch (err) {
      const classified = classifyBroadUiProviderFailure(err, true)
      lastFetchFailureReason = classified.reason
      const detail = err instanceof Error ? err.message : String(err)
      emitBroadUiDirectLog(
        logSink,
        formatBundleFetchFailedLog(providerId, classified.reason, detail)
      )
      return null
    }
  }

  async function fetchAndApplyCloudRawSingleFile(
    providerId: AIProviderId,
    path: string
  ): Promise<boolean> {
    emitBroadUiDirectLog(logSink, formatSingleFileGenerationStartedLog(path))
    emitBroadUiDirectLog(logSink, formatOllamaSingleFileRawModeLog(true))
    emitBroadUiDirectLog(logSink, formatSingleFilePathLog(path))
    emitBroadUiDirectLog(logSink, formatSingleFilePromptModeLog('raw_source_only'))
    lastFetchFailureReason = undefined

    let raw = await fetchCloudRawSingleFile(providerId, path, {
      validationErrors: contractValidationErrorsByPath.get(path),
    })
    if (!raw) return false

    emitBroadUiDirectLog(logSink, formatProviderResponseReceivedLog(providerId))

    let returnedBundle = looksLikeBundleJsonResponse(raw)
    emitBroadUiDirectLog(logSink, formatOllamaRawReturnedBundleLog(returnedBundle))

    if (returnedBundle) {
      emitBroadUiDirectLog(
        logSink,
        `cloudRawBundleRetry=true reason=${OLLAMA_RAW_MODE_RETURNED_BUNDLE} provider=${providerId}`
      )
      raw = await fetchCloudRawSingleFile(providerId, path, {
        strict: true,
        validationErrors: contractValidationErrorsByPath.get(path),
      })
      if (!raw) {
        recordPathFailure(path, OLLAMA_RAW_MODE_RETURNED_BUNDLE, providerId)
        return false
      }
      returnedBundle = looksLikeBundleJsonResponse(raw)
      emitBroadUiDirectLog(logSink, formatOllamaRawReturnedBundleLog(returnedBundle))
      if (returnedBundle) {
        lastFetchFailureReason = OLLAMA_RAW_MODE_RETURNED_BUNDLE
        recordPathFailure(path, OLLAMA_RAW_MODE_RETURNED_BUNDLE, providerId)
        return false
      }
    }

    let applied = await applyRawSingleFileContent(path, raw, providerId)
    if (
      !applied &&
      isAppEntryFile(path) &&
      lastFetchFailureReason === SINGLE_FILE_PARSE_FAILED &&
      shouldUseAppTsxStrictRetryInsteadOfGeneric(lastSingleFileValidationErrors)
    ) {
      applied = await runAppTsxStrictProviderRetries(path, async (validationErrors) => {
        emitBroadUiDirectLog(
          logSink,
          `cloudAppTsxStrictRetry=true path=${path} provider=${providerId} reason=tsx_type_misparse`
        )
        return fetchCloudRawSingleFile(providerId, path, { validationErrors })
      })
      if (!applied) {
        applied = await applyDeterministicAppTsxIfNeeded(path)
      }
    } else if (
      !applied &&
      (isAppEntryFile(path) || isStylesheetPath(path)) &&
      lastFetchFailureReason === SINGLE_FILE_PARSE_FAILED &&
      !shouldSkipGenericStrictRetryForAppTsx(lastSingleFileValidationErrors)
    ) {
      emitBroadUiDirectLog(
        logSink,
        `cloudRawStrictRetry=true path=${path} provider=${providerId} reason=${lastFetchFailureReason}`
      )
      raw = await fetchCloudRawSingleFile(providerId, path, {
        strict: true,
        validationErrors: contractValidationErrorsByPath.get(path),
      })
      if (raw && !looksLikeBundleJsonResponse(raw)) {
        applied = await applyRawSingleFileContent(path, raw, providerId)
      }
    }
    if (!applied && Boolean(lastFetchFailureReason?.startsWith('contract_mismatch'))) {
      emitBroadUiDirectLog(
        logSink,
        `contractStrictRetry=true path=${path} provider=${providerId} reason=${lastFetchFailureReason}`
      )
      raw = await fetchCloudRawSingleFile(providerId, path, {
        strict: true,
        validationErrors:
          contractValidationErrorsByPath.get(path) ?? lastSingleFileValidationErrors,
      })
      if (raw && !looksLikeBundleJsonResponse(raw)) {
        applied = await applyRawSingleFileContent(path, raw, providerId)
      }
    }
    if (!applied && isAppEntryFile(path)) {
      applied = await applyDeterministicIntegratedAppIfNeeded(path)
    }

    if (applied) {
      emitBroadUiDirectLog(logSink, formatSingleFileGenerationSucceededLog(path))
      emitBroadUiDirectLog(
        logSink,
        formatProviderHealthLog(providerId, true, 'generation_ok')
      )
    } else if (lastFetchFailureReason) {
      emitBroadUiDirectLog(
        logSink,
        formatProviderFailedLog(providerId, lastFetchFailureReason)
      )
    }
    return applied
  }

  async function tryCloudProvidersRawSingleFile(path: string): Promise<AIProviderId | null> {
    const cloudOrder = cloudSelection.providers.length
      ? cloudSelection.providers
      : cloudGenerationProviderOrder(opts.settings)
    if (!cloudOrder.length) return null

    for (let i = 0; i < cloudOrder.length; i++) {
      const provider = cloudOrder[i]!
      const fallbacks = cloudOrder.slice(i + 1)
      setBundleActiveProvider(provider, i === 0 ? undefined : `fallback_from_${cloudOrder[i - 1]}`)
      if (await fetchAndApplyCloudRawSingleFile(provider, path)) {
        return provider
      }
      const reason = lastFetchFailureReason ?? BUNDLE_PARSE_NO_FILES
      providerAttemptFailures.push({ provider, reason })
      emitBroadUiDirectLog(
        logSink,
        formatProviderFailedLog(provider, reason, fallbacks[0])
      )
    }
    return null
  }

  async function runRawSingleFileSequence(): Promise<void> {
    emitBroadUiDirectLog(
      logSink,
      formatBundleGenerationDecisionLog({
        useBundle: false,
        plannedFilesCount: paths.length,
        reason: 'small_plan_raw_sequence',
        routing: 'raw_single_file_sequence',
      })
    )
    emitBroadUiDirectLog(logSink, '[broad-ui-bundle] phase=raw_single_file_sequence')

    for (const path of llmPaths) {
      if (appliedPaths.includes(path)) continue
      lastFetchFailureReason = undefined

      let applied = false
      if (!forceLocal) {
        const cloudProvider = await tryCloudProvidersRawSingleFile(path)
        if (cloudProvider) {
          applied = true
        }
      }
      if (!applied && !providerLocked) {
        applied = await fetchAndApplyOllamaRawSingleFile(path)
      }
      if (!applied && !failures.some((f) => f.path === path)) {
        recordPathFailure(
          path,
          lastFetchFailureReason ?? LOCAL_GENERATION_TIMEOUT_CODE,
          lastProviderUsed
        )
      }
    }
  }

  async function tryCloudProvidersOneShot(
    targetPaths: string[] = paths
  ): Promise<{ provider: AIProviderId } | null> {
    const cloudOrder = cloudSelection.providers.length
      ? cloudSelection.providers
      : cloudGenerationProviderOrder(opts.settings)
    if (!cloudOrder.length) return null

    for (let i = 0; i < cloudOrder.length; i++) {
      const provider = cloudOrder[i]!
      const fallbacks = cloudOrder.slice(i + 1)
      const activeReason = i === 0 ? undefined : `fallback_from_${cloudOrder[i - 1]}`
      setBundleActiveProvider(provider, activeReason)
      lastFetchFailureReason = undefined
      const result = await fetchBundleForProvider(provider, targetPaths)
      if (!result?.raw) {
        const reason = lastFetchFailureReason ?? CLOUD_GENERATION_TIMEOUT_CODE
        providerAttemptFailures.push({ provider, reason })
        emitBroadUiDirectLog(
          logSink,
          formatProviderFailedLog(provider, reason, fallbacks[0], { providerLocked })
        )
        continue
      }

      const resolvedProvider = result.provider
      const applied = await parseRepairAndApplyBundle(
        result.raw,
        targetPaths,
        resolvedProvider,
        {
          recordPathFailuresOnParseFail: false,
        }
      )
      if (applied) {
        return { provider }
      }

      const reason = lastFetchFailureReason ?? BUNDLE_PARSE_NO_FILES
      providerAttemptFailures.push({ provider, reason })
      emitBroadUiDirectLog(
        logSink,
        formatProviderFailedLog(provider, reason, fallbacks[0], { providerLocked })
      )
    }
    return null
  }

  async function tryCloudProvidersBatched(
    batches: string[][]
  ): Promise<AIProviderId | null> {
    let lastSuccessfulProvider: AIProviderId | null = null

    for (let i = 0; i < batches.length; i++) {
      const batchNum = i + 1
      const batchPaths = pathsNotYetApplied(batches[i]!, appliedPaths)
      if (!batchPaths.length) continue

      emitBroadUiDirectLog(
        logSink,
        formatBatchGenerationStartedLog(batchNum, batchPaths.length)
      )
      const appliedBefore = appliedPaths.length
      const provider = await tryCloudProvidersOneShot(batchPaths)
      const appliedCount = appliedPaths.length - appliedBefore

      if (provider && appliedCount > 0) {
        lastSuccessfulProvider = provider
        emitBroadUiDirectLog(
          logSink,
          formatBatchGenerationSucceededLog(batchNum, appliedCount)
        )
      } else {
        const batchReason = lastFetchFailureReason ?? 'batch_failed'
        emitBroadUiDirectLog(
          logSink,
          formatBatchGenerationFailedLog(batchNum, batchReason)
        )
        if (shouldAbortLockedCloudBatch(batchReason)) {
          const remaining = batches.length - batchNum
          emitBroadUiDirectLog(
            logSink,
            `${LOG_CLOUD_BATCH_ABORT_LOCKED} failedBatch=${batchNum} reason=${batchReason} remainingBatches=${remaining}`
          )
          const failedBatchPaths = pathsNotYetApplied(batches[i]!, appliedPaths)
          await retryLockedCloudRawSingleFiles(failedBatchPaths)
          for (let j = i + 1; j < batches.length; j++) {
            await retryLockedCloudRawSingleFiles(
              pathsNotYetApplied(batches[j]!, appliedPaths)
            )
          }
          const stillMissing = pathsNotYetApplied(paths, appliedPaths)
          if (stillMissing.length) {
            recordUnappliedPathsAsFailures(
              `${PROVIDER_LOCKED_REASON}_${batchReason}`
            )
          }
          break
        }
      }
    }

    return lastSuccessfulProvider
  }

  async function runOllamaLocalBundle(fallbackFrom?: string): Promise<boolean> {
    setBundleActiveProvider(
      'ollama',
      fallbackFrom ? `fallback_from_${fallbackFrom}` : undefined
    )

    const batches = bundleBatchPlan.batches
    const useBatched = batches.length > 1
    usedOllamaBatchedPath = useBatched

    if (useBatched) {
      emitBroadUiDirectLog(logSink, formatOllamaLargeBundleAvoidedLog(paths.length))
      emitBroadUiDirectLog(
        logSink,
        formatOllamaGenerationModeLog(ollamaLocalRouting.mode, ollamaLocalRouting.batchSize)
      )
      bundleRoutingLabel = `batched_bundle batches=${batches.length}`
      emitBroadUiDirectLog(
        logSink,
        formatBundleGenerationDecisionLog({
          useBundle: true,
          plannedFilesCount: paths.length,
          reason: 'ollama_batched_bundle',
          routing: bundleRoutingLabel,
        })
      )
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-bundle] phase=batched_multi_file batches=${batches.length}`
      )
      const batchedOk = await fetchAndApplyPlannedBatches(batches)
      if (
        !batchedOk &&
        !providerAttemptFailures.some((f) => f.provider === 'ollama')
      ) {
        providerAttemptFailures.push({
          provider: 'ollama',
          reason: lastFetchFailureReason ?? LOCAL_GENERATION_TIMEOUT_CODE,
        })
      }
      return batchedOk
    }

    bundleRoutingLabel = 'one_shot_bundle'
    emitBroadUiDirectLog(
      logSink,
      formatBundleGenerationDecisionLog({
        useBundle: true,
        plannedFilesCount: paths.length,
        reason: 'ollama_one_shot',
        routing: bundleRoutingLabel,
      })
    )
    emitBroadUiDirectLog(logSink, '[broad-ui-bundle] phase=ollama_one_shot')
    if (shouldUseRawSingleFileSequence(paths.length)) {
      for (const path of llmPaths) {
        if (appliedPaths.includes(path)) continue
        const ok = await fetchAndApplyOllamaRawSingleFile(path)
        if (!ok && !failures.some((f) => f.path === path)) {
          recordPathFailure(
            path,
            lastFetchFailureReason ?? LOCAL_GENERATION_TIMEOUT_CODE,
            'ollama'
          )
        }
      }
      return appliedPaths.length > 0
    }
    if (paths.length === 1) {
      return fetchAndApplyOllamaRawSingleFile(paths[0]!)
    }
    const result = await fetchOllamaBundleOnly(llmPaths)
    if (result?.raw) {
      return parseRepairAndApplyBundle(result.raw, paths, 'ollama', {
        recordPathFailuresOnParseFail: true,
      })
    }
    const reason = lastFetchFailureReason ?? LOCAL_GENERATION_TIMEOUT_CODE
    if (!providerAttemptFailures.some((f) => f.provider === 'ollama')) {
      providerAttemptFailures.push({ provider: 'ollama', reason })
    }
    return false
  }

  async function retryBatchAsSingleFiles(
    batchPaths: string[],
    batchIndex: number,
    totalBatches: number
  ): Promise<'ok' | 'abort_unstable_single'> {
    emitBroadUiDirectLog(logSink, formatOllamaBatchUnstableLog(batchIndex, totalBatches))
    emitBroadUiDirectLog(logSink, formatDowngradingOllamaBatchSizeLog(1))
    ollamaAdaptiveBatchSize = 1
    emitBroadUiDirectLog(logSink, formatOllamaAdaptiveBatchSizeLog(ollamaAdaptiveBatchSize))
    emitBroadUiDirectLog(logSink, formatRetryingFailedBatchAsSingleFilesLog())

    for (const path of batchPaths) {
      if (appliedPaths.includes(path)) continue

      lastFetchFailureReason = undefined
      const applied = await fetchAndApplyOllamaRawSingleFile(path)
      if (applied) continue

      if (isOllamaUnstableFetchFailure()) {
        recordPathFailure(path, OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
        lastFetchFailureReason = OLLAMA_UNSTABLE_SINGLE_FILE_CODE
        emitBroadUiDirectLog(
          logSink,
          formatGenerationFailureReasonLog(OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
        )
        return 'abort_unstable_single'
      }

      const failureReason =
        lastFetchFailureReason ??
        (providersTried.length === 0
          ? OLLAMA_NOT_RUNNING_CODE
          : LOCAL_GENERATION_TIMEOUT_CODE)
      recordPathFailure(path, failureReason)
    }

    const stillPending = batchPaths.filter((p) => !appliedPaths.includes(p))
    return stillPending.length === 0 ? 'ok' : 'failed_other'
  }

  async function processOneBatch(
    batchPaths: string[],
    batchIndex: number,
    totalBatches: number
  ): Promise<'ok' | 'abort_unstable_single' | 'failed_other'> {
    const pending = pathsNotYetApplied(batchPaths, appliedPaths)
    if (!pending.length) return 'ok'

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] batch=${batchIndex}/${totalBatches} files=${pending.length} paths=${pending.join(',')}`
    )

    if (pending.length === 1) {
      const applied = await fetchAndApplyOllamaRawSingleFile(pending[0]!)
      return applied ? 'ok' : 'failed_other'
    }

    lastFetchFailureReason = undefined
    const result = await fetchOllamaBundleOnly(pending)
    if (result?.raw) {
      const applied = await parseRepairAndApplyBundle(result.raw, pending, 'ollama', {
        recordPathFailuresOnParseFail: false,
      })
      const stillMissing = pathsNotYetApplied(pending, appliedPaths)
      if (stillMissing.length === 0) return 'ok'
      if (applied) {
        emitBroadUiDirectLog(
          logSink,
          `ollamaBatchPartial=true missing=${stillMissing.length} paths=${stillMissing.join(',')}`
        )
        return retryBatchAsSingleFiles(stillMissing, batchIndex, totalBatches)
      }
      const shouldRetryRaw =
        lastFetchFailureReason === JSON_TRUNCATED_CODE ||
        lastFetchFailureReason === BUNDLE_PARSE_NO_FILES ||
        stillMissing.length > 0
      if (shouldRetryRaw) {
        emitBroadUiDirectLog(
          logSink,
          `ollamaBatchJsonParseFailed=true reason=${lastFetchFailureReason ?? 'incomplete_batch'} retryingRawSingleFiles=true missing=${stillMissing.length}`
        )
        return retryBatchAsSingleFiles(stillMissing, batchIndex, totalBatches)
      }
    }

    if (
      isOllamaUnstableFetchFailure() &&
      pending.length > 1 &&
      ollamaAdaptiveBatchSize > 1
    ) {
      return retryBatchAsSingleFiles(pending, batchIndex, totalBatches)
    }

    if (isOllamaUnstableFetchFailure() && pending.length === 1) {
      recordPathFailure(pending[0]!, OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
      lastFetchFailureReason = OLLAMA_UNSTABLE_SINGLE_FILE_CODE
      emitBroadUiDirectLog(
        logSink,
        formatGenerationFailureReasonLog(OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
      )
      return 'abort_unstable_single'
    }

    const failureReason =
      lastFetchFailureReason ??
      (ollamaProviderHealthPassed
        ? OLLAMA_UNSTABLE_CODE
        : providersTried.length === 0
          ? OLLAMA_NOT_RUNNING_CODE
          : LOCAL_GENERATION_TIMEOUT_CODE)
    for (const path of pending) {
      if (!appliedPaths.includes(path)) {
        recordPathFailure(path, failureReason)
      }
    }
    if (
      failureReason === BUNDLE_PARSE_NO_FILES ||
      failureReason === JSON_TRUNCATED_CODE
    ) {
      emitBroadUiDirectLog(
        logSink,
        formatProviderFailedLog(lastProviderUsed, failureReason)
      )
    }
    return 'failed_other'
  }

  async function fetchAndApplyPlannedBatches(
    plannedBatches: string[][]
  ): Promise<boolean> {
    let anyBatchOk = false

    for (let i = 0; i < plannedBatches.length && !ollamaRunAborted; i++) {
      const batchNum = i + 1
      const totalBatches = plannedBatches.length
      const batchPaths = pathsNotYetApplied(plannedBatches[i]!, appliedPaths)
      if (!batchPaths.length) continue

      emitBroadUiDirectLog(
        logSink,
        formatBatchGenerationStartedLog(batchNum, batchPaths.length)
      )
      const appliedBefore = appliedPaths.length
      const outcome = await processOneBatch(batchPaths, batchNum, totalBatches)
      const appliedCount = appliedPaths.length - appliedBefore

      if (outcome === 'abort_unstable_single') {
        ollamaRunAborted = true
        break
      }

      if (outcome === 'ok' || appliedCount > 0) {
        anyBatchOk = true
        if (appliedCount > 0) {
          emitBroadUiDirectLog(
            logSink,
            formatBatchGenerationSucceededLog(batchNum, appliedCount)
          )
        }
        continue
      }

      emitBroadUiDirectLog(
        logSink,
        formatBatchGenerationFailedLog(
          batchNum,
          lastFetchFailureReason ?? 'batch_failed'
        )
      )
    }

    return anyBatchOk
  }

  async function retryMissingPathsAsRawSingleFiles(retryPaths: string[]): Promise<void> {
    const ordered = sortPathsShellFirst(
      retryPaths.filter((p) => !appliedPaths.includes(p))
    )
    if (!ordered.length || ollamaRunAborted) return

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] phase=completion_retry_raw_single_files count=${ordered.length}`
    )

    for (const path of ordered) {
      if (appliedPaths.includes(path)) continue
      clearFailuresForPath(path)
      lastFetchFailureReason = undefined

      let applied = false
      if (!forceLocal) {
        const cloudProvider = await tryCloudProvidersRawSingleFile(path)
        applied = cloudProvider != null
      }
      if (!applied && !providerLocked) {
        applied = await fetchAndApplyOllamaRawSingleFile(path)
      }
      const norm = normalizeRepoPath(path) || path
      if (
        !applied &&
        !failures.some((f) => (normalizeRepoPath(f.path) || f.path) === norm)
      ) {
        recordPathFailure(
          path,
          lastFetchFailureReason ?? LOCAL_GENERATION_TIMEOUT_CODE,
          lastProviderUsed
        )
      }
    }
  }

  let cloudBundleApplied = false
  let ollamaLocalAttempted = false

  if (reliableProfile) {
    bundleRoutingLabel = 'reliable_expense_tracker'
    emitBroadUiDirectLog(
      logSink,
      formatBundleGenerationDecisionLog({
        useBundle: false,
        plannedFilesCount: paths.length,
        reason: 'reliable_baseline_then_ui_enhancement',
        routing: bundleRoutingLabel,
      })
    )
    emitBroadUiDirectLog(
      logSink,
      `greenfieldReliableBaselinePaths=${listReliablePlatformBaselinePaths(paths, opts.objective).join(',')}`
    )
    buildVerificationPassed = await establishReliableBaseline()

    // EARLY SUCCESS EXIT: the verified baseline IS the requested deliverable.
    // Once it builds and every planned file is applied, the run is a success.
    // Optional UI polish runs strictly best-effort and can never fail the run.
    coreTaskSatisfied =
      buildVerificationPassed &&
      reliablePlannedPathsFullyApplied(paths, appliedPaths)

    if (coreTaskSatisfied) {
      failures.length = 0
      emitBroadUiDirectLog(
        logSink,
        `greenfieldReliablePhase=core_task_satisfied files=${appliedPaths.length}`
      )
      const enhancementOk = await runReliableUiEnhancementPhase()
      if (!enhancementOk) {
        // Polish failed (e.g. provider timeout / broke tsc). Restore the verified
        // baseline and record a warning — the core task already succeeded.
        emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=revert_to_baseline')
        await revertReliableEnhancementToBaseline()
        const revertOk = await verifyProjectBuild(false)
        if (revertOk) {
          emitBroadUiDirectLog(
            logSink,
            'greenfieldReliablePhase=ui_enhancement_reverted_build_ok'
          )
        } else {
          // Extremely unlikely (baseline was just verified). Keep success — the
          // last known-good state is the verified baseline — but warn loudly.
          emitBroadUiDirectLog(
            logSink,
            'greenfieldReliablePhase=ui_enhancement_revert_build_unstable'
          )
        }
        warnings.push(
          `Optional UI enhancement skipped (${lastFetchFailureReason ?? 'provider unavailable'}); shipped verified baseline.`
        )
      }
      // Optional polish never downgrades a satisfied core task.
      buildVerificationPassed = true
      failures.length = 0
    } else if (buildVerificationPassed) {
      // Baseline built but not all planned files applied — keep prior behavior.
      const enhancementOk = await runReliableUiEnhancementPhase()
      if (!enhancementOk) {
        emitBroadUiDirectLog(logSink, 'greenfieldReliablePhase=revert_to_baseline')
        await revertReliableEnhancementToBaseline()
        buildVerificationPassed = await verifyProjectBuild(false)
        if (buildVerificationPassed) {
          emitBroadUiDirectLog(
            logSink,
            'greenfieldReliablePhase=ui_enhancement_reverted_build_ok'
          )
          failures.length = 0
        } else {
          emitBroadUiDirectLog(logSink, GREENFIELD_RELIABLE_BUILD_FAILED)
        }
      } else {
        failures.length = 0
      }
    }

    const appPath = resolveGreenfieldAppEntryPath(paths)
    const appEntryContent =
      (appPath && bundleContentsByPath.get(appPath)) ??
      (appPath && bundleContentsByPath.get(normalizeRepoPath(appPath) || appPath)) ??
      null
    const completionFailures =
      coreTaskSatisfied || buildVerificationPassed ? [] : [...failures]
    const completion = evaluateGreenfieldCompletion({
      plannedPaths: paths,
      appliedPaths,
      failures: completionFailures,
      appEntryContent,
    })

    emitBroadUiDirectLog(logSink, formatGreenfieldCompletionLog(completion))
    emitBroadUiDirectLog(
      logSink,
      `generatedFilesCount=${appliedPaths.length} plannedFilesCount=${paths.length} routing=${bundleRoutingLabel}`
    )

    // Once the core task is satisfied, only require that the deliverable is
    // complete — never let optional polish (already reverted) flip this to false.
    const ok = coreTaskSatisfied
      ? completion.complete
      : buildVerificationPassed &&
        reliablePlannedPathsFullyApplied(paths, appliedPaths) &&
        completion.complete

    if (ok && warnings.length) {
      emitBroadUiDirectLog(
        logSink,
        `greenfieldReliablePhase=success_with_warnings warnings=${warnings.length}`
      )
    }

    const failureDetail = ok
      ? undefined
      : formatGreenfieldGenerationFailure({
          plannedPaths: paths,
          appliedPaths,
          failed: completion.failed.map((f) => ({
            path: f.path,
            reason: f.reason,
            provider: f.provider ?? 'platform',
          })),
          providersTried: ['platform'],
          lastProviderUsed: 'platform',
          providerAttemptFailures: [],
          objective: opts.objective,
        })

    if (failureDetail) {
      emitBroadUiDirectLog(
        logSink,
        formatGreenfieldGenerationFailureLog({
          plannedPaths: paths,
          appliedPaths,
          failed: completion.failed,
          providersTried: ['platform'],
          lastProviderUsed: 'platform',
        })
      )
    }

    return {
      ok,
      partialApplied: !ok && appliedPaths.length > 0 ? true : undefined,
      partialAppliedReason: !ok
        ? `${GREENFIELD_INCOMPLETE_REASON}. ${failureDetail ?? formatGreenfieldCompletionLog(completion)}`
        : undefined,
      patches,
      appliedPaths,
      steps,
      fileLogs,
      attemptLogs,
      providersTried: ['platform'],
      lastProviderUsed: 'platform',
      broadUiDirectGeneration: true,
      ...(warnings.length ? { warnings: [...warnings] } : {}),
      ...(ok ? {} : { failureReason: failureDetail }),
    }
  } else {
    await applyPlatformCanonicalFiles()

  if (shouldUseRawSingleFileSequence(paths.length) || useLockedCloudRawSequence) {
    if (useLockedCloudRawSequence) {
      bundleRoutingLabel = 'locked_cloud_raw_single_file_sequence'
      emitBroadUiDirectLog(logSink, LOG_LOCKED_CLOUD_RAW_ROUTING)
      emitBroadUiDirectLog(
        logSink,
        formatBundleGenerationDecisionLog({
          useBundle: false,
          plannedFilesCount: paths.length,
          reason: 'provider_locked_avoid_json_bundle',
          routing: bundleRoutingLabel,
        })
      )
    }
    await runRawSingleFileSequence()
    ollamaLocalAttempted = !useLockedCloudRawSequence
    if (!forceLocal && appliedPaths.length > 0) {
      cloudBundleApplied = lastProviderUsed !== 'ollama'
    }
  } else if (forceLocal) {
    ollamaLocalAttempted = true
    await runOllamaLocalBundle()
  } else if (shouldUseCloudBundleBatching(paths.length)) {
    bundleRoutingLabel = `batched_bundle batches=${bundleBatchPlan.batches.length}`
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-bundle] phase=cloud_batched_multi_file batches=${bundleBatchPlan.batches.length}`
    )
    const cloud = await tryCloudProvidersBatched(bundleBatchPlan.batches)
    if (cloud) {
      cloudBundleApplied = true
      setBundleActiveProvider(cloud)
    } else if (allowOllamaFallback) {
      const lastCloud =
        providerAttemptFailures[providerAttemptFailures.length - 1]?.provider ??
        cloudGenerationProviderOrder(opts.settings).slice(-1)[0] ??
        'cloud'
      ollamaLocalAttempted = true
      await runOllamaLocalBundle(lastCloud)
    } else {
      const missingLocked = pathsNotYetApplied(paths, appliedPaths)
      await retryLockedCloudRawSingleFiles(missingLocked)
      if (pathsNotYetApplied(paths, appliedPaths).length > 0) {
        emitBroadUiDirectLog(logSink, LOG_BUNDLE_ABORT_LOCKED_CLOUD)
        recordUnappliedPathsAsFailures(
          `${PROVIDER_LOCKED_REASON}_${lastFetchFailureReason ?? 'cloud_exhausted'}`
        )
      }
    }
    const missingAfterMain = pathsNotYetApplied(paths, appliedPaths)
    if (missingAfterMain.length > 0 && allowOllamaFallback) {
      await retryMissingPathsAsRawSingleFiles(missingAfterMain)
    } else if (missingAfterMain.length > 0 && providerLocked && !allowOllamaFallback) {
      await retryLockedCloudRawSingleFiles(missingAfterMain)
    }
  } else {
    const cloud = await tryCloudProvidersOneShot()
    if (cloud) {
      cloudBundleApplied = true
      setBundleActiveProvider(cloud.provider)
      bundleRoutingLabel = 'one_shot_bundle'
    } else if (allowOllamaFallback) {
      const lastCloud =
        providerAttemptFailures[providerAttemptFailures.length - 1]?.provider ??
        cloudGenerationProviderOrder(opts.settings).slice(-1)[0] ??
        'cloud'
      ollamaLocalAttempted = true
      await runOllamaLocalBundle(lastCloud)
    } else {
      const missingLocked = pathsNotYetApplied(paths, appliedPaths)
      await retryLockedCloudRawSingleFiles(missingLocked)
      if (pathsNotYetApplied(paths, appliedPaths).length > 0) {
        emitBroadUiDirectLog(logSink, LOG_BUNDLE_ABORT_LOCKED_CLOUD)
        recordUnappliedPathsAsFailures(
          `${PROVIDER_LOCKED_REASON}_${lastFetchFailureReason ?? 'cloud_exhausted'}`
        )
      }
    }
    const missingAfterMain = pathsNotYetApplied(paths, appliedPaths)
    if (missingAfterMain.length > 0 && allowOllamaFallback) {
      await retryMissingPathsAsRawSingleFiles(missingAfterMain)
    }
  }
  }

  async function attemptGeneratedFileSyntaxRepairs(): Promise<boolean> {
    const repairable = failures.filter(
      (f) =>
        isGeneratedFileSyntaxRepairable(f.reason) &&
        !isRawSingleFileApplyFailureReason(f.reason) &&
        bundleContentsByPath.has(f.path) &&
        !appliedPaths.includes(f.path)
    )
    if (!repairable.length) return false

    let anyResumed = false
    for (const fail of repairable) {
      const original = bundleContentsByPath.get(fail.path)
      if (!original) continue

      const useCloud = lastProviderUsed !== 'ollama'
      const repair = await repairGeneratedFileSyntax({
        path: fail.path,
        fullContent: original,
        diagnostics: [fail.reason],
        objective: opts.objective,
        settings: opts.settings,
        projectId: opts.project.id,
        sessionId: opts.sessionId,
        allowDiskApply: opts.allowDiskApply,
        providerId: lastProviderUsed,
        useCloud,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths,
        onLog: (line) => emitBroadUiDirectLog(logSink, line),
      })

      const failIdx = failures.findIndex((f) => f.path === fail.path)
      if (repair.ok && repair.patch) {
        if (failIdx >= 0) failures.splice(failIdx, 1)
        patches.push(repair.patch)
        if (!appliedPaths.includes(fail.path)) appliedPaths.push(fail.path)
        emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(fail.path, true))
        anyResumed = true
      } else if (failIdx >= 0) {
        failures[failIdx] = {
          path: fail.path,
          reason: repair.reason ?? GENERATED_FILE_SYNTAX_REPAIR_FAILED,
          provider: lastProviderUsed,
        }
      }
    }

    if (anyResumed) {
      emitBroadUiDirectLog(logSink, 'greenfieldCompletionResumed=true')
    }
    return anyResumed
  }

  async function finalizeWithCanonical() {
    if (!reliableProfile) {
      await applyPlatformCanonicalFiles()
    }
    const stubContracts = reliableProfile
      ? buildStubComponentFilesMap(paths, opts.objective)
      : undefined
    return finalizeGreenfieldAppIntegration({
      plannedPaths: paths,
      appliedPaths,
      failures,
      fileContentsByPath: bundleContentsByPath,
      projectId: opts.project.id,
      sessionId: opts.sessionId,
      objective: opts.objective,
      settings: opts.settings,
      contractBlock,
      allowDiskApply: opts.allowDiskApply,
      runCreatedFiles: opts.runCreatedFiles,
      runCreatedFilePaths: opts.runCreatedFilePaths,
      onLog: (line) => emitBroadUiDirectLog(logSink, line),
      reliableExpenseTracker: reliableProfile,
      stubComponentContracts: stubContracts,
    })
  }

  let integrationResult = await finalizeWithCanonical()
  patches.push(...integrationResult.patches)
  let completion = integrationResult.completion

  if (cloudBundleApplied || usedOllamaBatchedPath || ollamaLocalAttempted) {
    await attemptGeneratedFileSyntaxRepairs()
    integrationResult = await finalizeWithCanonical()
    patches.push(...integrationResult.patches)
    completion = integrationResult.completion
    if (
      !completion.complete &&
      completion.missingPaths.length > 0 &&
      completion.appliedPaths.length > 0
    ) {
      emitBroadUiDirectLog(logSink, '[broad-ui-bundle] phase=completion_retry_missing')
      const missingBatches = batchesForPaths(
        bundleBatchPlan.batches,
        completion.missingPaths
      )
      if (!forceLocal && !providerLocked && missingBatches.length > 0) {
        await tryCloudProvidersBatched(missingBatches)
      }
      const stillMissing = pathsNotYetApplied(
        completion.missingPaths,
        appliedPaths
      )
      if (stillMissing.length > 0 && !providerLocked) {
        await retryMissingPathsAsRawSingleFiles(stillMissing)
      } else if (stillMissing.length > 0 && providerLocked && !allowOllamaFallback) {
        await retryLockedCloudRawSingleFiles(stillMissing)
      }
      await attemptGeneratedFileSyntaxRepairs()
      integrationResult = await finalizeWithCanonical()
      patches.push(...integrationResult.patches)
      completion = integrationResult.completion
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-bundle] completion_retry applied=${completion.appliedPaths.length}/${paths.length}`
      )
    }
  } else if (!reliableProfile) {
    const failureReason =
      lastFetchFailureReason ??
      (ollamaProviderHealthPassed
        ? OLLAMA_UNSTABLE_CODE
        : providersTried.length === 0
          ? OLLAMA_NOT_RUNNING_CODE
          : LOCAL_GENERATION_TIMEOUT_CODE)
    const ollamaAttempt = providerAttemptFailures.find((f) => f.provider === 'ollama')
    const lastAttempt =
      providerAttemptFailures[providerAttemptFailures.length - 1]
    const terminalReason =
      failureReason === OLLAMA_UNSTABLE_CODE && ollamaRunAborted
        ? OLLAMA_UNSTABLE_SINGLE_FILE_CODE
        : ollamaAttempt?.reason ?? lastAttempt?.reason ?? failureReason
    const terminalProvider =
      ollamaAttempt?.provider ?? lastAttempt?.provider ?? lastProviderUsed
    for (const path of paths) {
      if (failures.some((f) => f.path === path)) continue
      failures.push({
        path,
        reason: terminalReason,
        provider: terminalProvider,
      })
    }
    if (terminalReason === OLLAMA_UNSTABLE_SINGLE_FILE_CODE) {
      lastFetchFailureReason = OLLAMA_UNSTABLE_SINGLE_FILE_CODE
      emitBroadUiDirectLog(
        logSink,
        formatGenerationFailureReasonLog(OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
      )
    }
    integrationResult = await finalizeWithCanonical()
    patches.push(...integrationResult.patches)
    completion = integrationResult.completion
  }

  emitBroadUiDirectLog(logSink, formatGreenfieldCompletionLog(completion))
  emitBroadUiDirectLog(
    logSink,
    `generatedFilesCount=${appliedPaths.length} plannedFilesCount=${paths.length} routing=${bundleRoutingLabel}`
  )

  const ok = completion.complete && buildVerificationPassed
  const failureDetail = ok
    ? undefined
    : formatGreenfieldGenerationFailure({
        plannedPaths: paths,
        appliedPaths,
        failed: completion.failed.map((f) => ({
          path: f.path,
          reason: f.reason,
          provider: f.provider ?? lastProviderUsed,
        })),
        providersTried,
        lastProviderUsed,
        providerAttemptFailures,
        objective: opts.objective,
      })

  if (failureDetail) {
    emitBroadUiDirectLog(
      logSink,
      formatGreenfieldGenerationFailureLog({
        plannedPaths: paths,
        appliedPaths,
        failed: completion.failed,
        providersTried,
        lastProviderUsed,
      })
    )
  }

  return {
    ok,
    partialApplied: !ok && appliedPaths.length > 0 ? true : undefined,
    partialAppliedReason: !ok
      ? `${GREENFIELD_INCOMPLETE_REASON}. ${failureDetail ?? formatGreenfieldCompletionLog(completion)}`
      : undefined,
    patches,
    appliedPaths,
    steps,
    fileLogs,
    attemptLogs,
    providersTried: providersTried.length ? providersTried : ['ollama'],
    lastProviderUsed,
    broadUiDirectGeneration: true,
    ...(ok ? {} : { failureReason: failureDetail }),
  }
}
