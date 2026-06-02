import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentPatch, AgentPlan } from '@/types/agent'
import type { RunApprovalMode } from '@/types/agent-run'
import type {
  AgentToolName,
  ComposerToolStep,
  ToolLoopMessage,
  ToolLoopTurn,
} from '@/types/tool-loop'
import type { ChatCompletionMessage } from '@/lib/ai'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { resolveProviderForRequest } from '@/lib/ai/router'
import {
  detectMicroEditTask,
  isCloudTokenSaverEnabled,
} from '@/lib/ai/cloud-token-saver'
import { formatSliceDiagnosticsLine } from '@/lib/ai/cloud-file-slice'
import { useCloudBoostStore } from '@/store/useCloudBoostStore'
import { isCloudRateLimitError } from '@/lib/ai/cloud-rate-limit'
import { RunPausedForLaterError } from '@/lib/agent/run-paused-error'
import { OpenRouterModelUnavailableError } from '@/lib/ai/openrouter-errors'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'
import { buildToolLoopSystemPrompt } from '@/lib/agent/tool-loop/prompt'
import { buildEditFileTurnReminderForRun } from '@/lib/agent/tool-loop/edit-file-args'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { pickBroadUiFocusPath } from '@/lib/agent/edit-targeting'
import {
  attemptBroadUiFullContentRecovery,
  broadUiRecoveryTargetPaths,
  FAILED_NO_EDITS_REASON,
  FAILED_NO_EDITS_SUGGESTION,
  type BroadUiRecoveryDiagnostics,
} from '@/lib/agent/broad-ui-full-content-recovery'
import {
  runBroadUiDirectFileGeneration,
  shouldUseBroadUiDirectGenerationFirst,
  defaultCommandsAfterBroadUiDirectGen,
  FAILED_NO_FULL_CONTENT_REASON,
  FAILED_NO_FULL_CONTENT_SUGGESTION,
} from '@/lib/agent/broad-ui-direct-generation'
import {
  BroadUiModelStallError,
  buildBroadUiFullContentStrictRetryPrompt,
  completeChatWithBroadUiStallGuard,
  emitBroadUiFullContentRetryDiagnostics,
  MAX_BROAD_UI_MODEL_STALLS,
} from '@/lib/agent/broad-ui-full-content-retry'
import { loadProjectRules } from '@/lib/agent/tool-loop/rules'
import {
  parseAtMentions,
  resolveAtMentions,
  buildMentionsPromptNote,
} from '@/lib/agent/tool-loop/mentions'
import {
  mergeAllowedEditScopes,
  resolveScopedEditFiles,
} from '@/lib/agent/tool-loop/scope-files'
import { isScopedAppShellFollowUp } from '@/lib/agent/scoped-app-follow-up'
import {
  filterPathsByUserExclusions,
  parseUserExcludedPathsFromTask,
} from '@/lib/agent/user-file-scope'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  validateToolArgs,
  toolValidationRetryMessage,
} from '@/lib/agent/tool-loop/tool-validate'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import {
  buildToolStep,
  emitParseFailureStep,
  emitValidationFailedStep,
  openEditedFileInEditor,
} from '@/lib/agent/composer-stream'
import {
  clearHeartbeat,
  emitDecision,
  emitHeartbeat,
  patchLiveStep,
} from '@/lib/agent/agent-live-stream'
import {
  EditRetryTracker,
  formatValidationIssueLines,
  MAX_EDIT_VALIDATION_RETRIES,
} from '@/lib/agent/edit-recovery'
import { toRunApprovalMode } from '@/lib/agent/approval-mode'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import {
  AGENT_CONTEXT_TIER,
  AGENT_TOOL_NUM_PREDICT,
} from '@/lib/agent/agent-behavior'
import { generateId } from '@/lib/utils'
import type { ErrorFixTarget } from '@/lib/agent/error-fix-target'
import {
  normalizeToolArgs,
  resolveAgentToolName,
  unknownToolRetryMessage,
} from '@/lib/agent/tool-loop/tool-names'
import {
  AgentWorkingMemory,
  getRepoIntelligence,
  scheduleRepoIntelligenceRefresh,
} from '@/lib/agent/repo-intelligence'
import {
  buildParseCapExceededMessage,
  buildParseRepairPrompt,
  extractAndRepairToolJson,
  extractInvalidToolName,
  getModelCapabilityProfile,
  MAX_PARSE_FAILURES_PER_RUN,
  ParseFailureTracker,
  STRICT_TOOL_ONLY_REMINDER,
  TOOL_JSON_EXAMPLES,
} from '@/lib/agent/tool-loop/tool-loop-parse'
import { resolveDeterministicToolPlan } from '@/lib/agent/tool-loop/deterministic-tool-plan'
import {
  editPathsFromToolSteps,
  preloadReadsForEditPaths,
} from '@/lib/agent/read-before-edit-hydrate'
import { getPlanProgressLabel } from '@/lib/agent/agent-run-context'
import { emitStatusStep } from '@/lib/agent/composer-stream'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import {
  formatEnhancementRoutingDiagnostic,
} from '@/lib/agent/enhancement-intent'
import {
  resolveAppTaskRouting,
  shouldUseGenericScaffoldMode,
} from '@/lib/agent/app-intent'
import { buildGenericProductBlueprint } from '@/lib/agent/generic-product-blueprint'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { formatGreenfieldContextPreservedLog } from '@/lib/agent/greenfield-run-state'
import {
  isEffectiveGreenfieldCreate,
  routingIntentObjective,
} from '@/lib/agent/run-routing-context'
import {
  buildConstraintPromptBlock,
  parseEditConstraints,
  type EditConstraintPolicy,
} from '@/lib/agent/edit-constraints'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { buildTurnRetrievalBlock } from '@/lib/agent/retrieval-context'
import {
  formatTelemetrySummary,
  recordToolLoopTurn,
} from '@/lib/agent/tool-loop/tool-loop-telemetry'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import { getPlanCreatePaths } from '@/lib/agent/plan-classification'
import { ToolLoopProgressionTracker } from '@/lib/agent/tool-loop/tool-loop-progression'
import { applyProgressionRoute } from '@/lib/agent/tool-loop/tool-loop-router'
import {
  buildStrictEditFilePrompt,
  resolveProgressionFallbackEdits,
} from '@/lib/agent/tool-loop/progression-edit-fallback'
import { loadPathContent } from '@/lib/agent/read-before-edit-hydrate'
import { persistRunCreatedForRun } from '@/lib/agent/edit-policy-resolver'

const DEFAULT_MAX_TOOL_STEPS = 28

export interface ToolLoopCallbacks {
  onStream: (
    type: 'action' | 'terminal' | 'edit' | 'status' | 'retry',
    message: string
  ) => void
  onToolStep: (step: ComposerToolStep) => void
  shouldContinue: () => boolean
}

export interface ToolLoopResult {
  patches: AgentPatch[]
  suggestedCommands: string[]
  steps: number
  /** Paths written during the loop (auto-apply mode) */
  appliedPaths: string[]
  /** Files that exceeded validation retries — run should ask the user */
  escalatedPaths?: string[]
  escalationMessage?: string
  /** Tool JSON parse cap exceeded — run stopped */
  parseStopped?: boolean
  parseStopMessage?: string
  /** Repeated read_file / no edit progression — replan */
  progressionStalled?: boolean
  progressionStallMessage?: string
  /** Broad UI rebuild — no files written after recovery */
  failedNoEdits?: boolean
  failedNoEditsReason?: string
  suggestedRecoveryAction?: string
  /** Broad UI direct raw file generation failed before tool JSON loop */
  failedNoFullContent?: boolean
  failedNoFullContentReason?: string
  broadUiDirectGeneration?: boolean
  /** App.tsx (or other) applied via direct gen but not all target files */
  partialApplied?: boolean
  partialAppliedReason?: string
  broadUiRecovery?: BroadUiRecoveryDiagnostics
  /** Non-fatal notices (e.g. optional provider timeouts after core success). */
  warnings?: string[]
}

interface ParsedTurn {
  turn: ToolLoopTurn
  aliasedFrom?: string
}

type RawToolTurn = {
  tool?: string
  thought?: string
  args?: Record<string, unknown> | string
  done?: boolean
  path?: string
  file?: string
  filepath?: string
  file_path?: string
  target?: string
  command?: string
  query?: string
  pattern?: string
  find?: string
  replace?: string
  summary?: string
}

function coalesceToolArgs(tool: AgentToolName, raw: RawToolTurn): Record<string, unknown> {
  let base: Record<string, unknown> = {}
  if (raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args)) {
    base = { ...(raw.args as Record<string, unknown>) }
  } else if (typeof raw.args === 'string' && raw.args.trim()) {
    if (tool === 'read_file' || tool === 'edit_file' || tool === 'list_dir') {
      base = { path: raw.args.trim() }
    } else if (tool === 'grep') {
      base = { query: raw.args.trim() }
    } else if (tool === 'run_terminal') {
      base = { command: raw.args.trim() }
    }
  }

  const hoist: Array<keyof RawToolTurn> = [
    'path',
    'file',
    'filepath',
    'file_path',
    'target',
    'command',
    'query',
    'pattern',
    'find',
    'replace',
    'summary',
  ]
  for (const key of hoist) {
    const v = raw[key]
    if (v != null && v !== '' && base[key as string] == null) {
      base[key as string] = v
    }
  }

  return normalizeToolArgs(tool, base) ?? base
}

function parseTurnFromExtract(
  extract: ReturnType<typeof extractAndRepairToolJson>
): ParsedTurn | null {
  const { data, errors } = extract
  if (!data || typeof data !== 'object') {
    console.warn('[tool-loop] parse failed', errors)
    return null
  }
  const rawTurn = data as RawToolTurn
  const rawTool = rawTurn.tool
  if (!rawTool) return null

  const resolved = resolveAgentToolName(rawTool)
  if (!resolved.tool) return null

  const tool = resolved.tool
  const args = coalesceToolArgs(tool, rawTurn)

  return {
    turn: {
      thought: rawTurn.thought,
      tool,
      args,
      done: rawTurn.done,
    },
    aliasedFrom: resolved.aliasedFrom,
  }
}

export async function runToolLoop(opts: {
  project: ProjectProfile
  settings: AppSettings
  sessionId: string
  objective: string
  plan: AgentPlan
  approvalMode: RunApprovalMode
  memoryPrompt?: string
  errorFixTarget?: ErrorFixTarget
  errorFixTargets?: ErrorFixTarget[]
  isErrorFix?: boolean
  /** Phase 4: after outcome escalation, prefer built-in template over model JSON. */
  forceDeterministicTemplate?: boolean
  /** Auto-injected project + plan + pre-edit scan context */
  agentContextBlock?: string
  fileMap?: ProjectFileMap
  /** Paths created on disk during this run (for full-file edit fallback). */
  runCreatedFilePaths?: string[]
  scaffoldMode?: boolean
  runStartedAsGreenfield?: boolean
  productBlueprintPaths?: string[]
  greenfieldPlan?: import('@/lib/agent/greenfield-planner').GreenfieldAppPlan
  repoPath?: string
  greenfieldChildProjectCwd?: string | null
  constraintPolicy?: EditConstraintPolicy
  editTargetingNote?: string
  callbacks: ToolLoopCallbacks
}): Promise<ToolLoopResult> {
  const {
    project,
    settings,
    sessionId,
    objective,
    plan,
    approvalMode,
    memoryPrompt,
    agentContextBlock,
    fileMap,
    runCreatedFilePaths,
    errorFixTarget,
    isErrorFix,
    forceDeterministicTemplate,
    callbacks,
  } = opts

  const scheduledCreations = new Set(
    getPlanCreatePaths(plan)
      .map((p) => normalizeRepoPath(p))
      .filter(Boolean)
  )
  const runCreatedFiles = new Set<string>()
  for (const p of runCreatedFilePaths ?? []) {
    const norm = normalizeRepoPath(p)
    if (norm) runCreatedFiles.add(norm)
  }

  const mode = toRunApprovalMode(approvalMode)
  const routingObjective = routingIntentObjective(objective)
  const runStartedAsGreenfield =
    opts.runStartedAsGreenfield === true && isEffectiveGreenfieldCreate(objective)

  if (runStartedAsGreenfield) {
    callbacks.onStream('status', formatGreenfieldContextPreservedLog())
  }

  const editPolicy = resolveEditPolicy({
    objective: routingObjective,
    isErrorFix,
    errorFixTargetFile: errorFixTarget?.filePath ?? null,
    runStartedAsGreenfield,
  })
  callbacks.onStream('status', `Edit policy: ${editPolicy.label}`)
  const taskRouting = resolveAppTaskRouting(routingObjective, {
    scaffoldMode: opts.scaffoldMode ?? shouldUseGenericScaffoldMode(routingObjective),
    runStartedAsGreenfield,
  })
  callbacks.onStream(
    'status',
    formatEnhancementRoutingDiagnostic({
      enhancementIntent: taskRouting.enhancementIntent,
      broadUiDirectGeneration: taskRouting.broadUiDirectGeneration,
      repairMode: taskRouting.repairMode,
    })
  )
  /** Review-first runs must apply only via run-engine after user approval. */
  const allowToolLoopDiskApply = mode !== 'review_first'
  const rules = await loadProjectRules(project.id)
  const mentions = await resolveAtMentions(project.id, parseAtMentions(objective))
  const mentionNote = buildMentionsPromptNote(mentions)
  const constraintPolicy =
    opts.constraintPolicy ?? parseEditConstraints(objective, { fileMap })
  const scopedFiles = await resolveScopedEditFiles(project.id, objective, mentions)
  const allowedEditFiles = mergeAllowedEditScopes(
    scopedFiles,
    constraintPolicy.allowedPaths,
    opts.errorFixTargets?.map((t) => t.filePath)
  )
  const toolCtx = {
    allowedEditFiles,
    constraintPolicy,
    fileMap,
    scheduledCreations,
    runCreatedFiles,
    runCreatedFilePaths,
    objective,
    isTargetedRepair: isErrorFix,
    onPolicyDiagnostic: (msg: string) => callbacks.onStream('status', msg),
  }

  let taskObjective = `${objective}${mentionNote}`
  if (errorFixTarget?.filePath) {
    taskObjective += `\nFix errors only in: ${errorFixTarget.filePath}`
  }
  const microRouting = detectMicroEditTask(objective, allowedEditFiles)
  const toolLoopRoutePreview = resolveProviderForRequest(settings, {
    requestKind: 'tool_loop',
    broadRebuild: editPolicy.kind === 'broad_rebuild',
    multiFile: plan.filesLikelyChanged.length > 1,
  })
  const cloudSaver =
    toolLoopRoutePreview.resolution.providerId !== 'ollama' &&
    isCloudTokenSaverEnabled(settings)

  const cloudToolExecuteOpts = cloudSaver
    ? {
        cloudFileSlicing: true as const,
        onFileSlice: (d: import('@/lib/ai/cloud-file-slice').FileSliceDiagnostics) => {
          callbacks.onStream('status', formatSliceDiagnosticsLine(d))
          const prev = useCloudBoostStore.getState().lastPromptEstimate
          const slices = [...(prev?.fileSlices ?? []), d]
          if (prev) {
            useCloudBoostStore.getState().setLastPromptEstimate({
              ...prev,
              fileSlices: slices,
            })
          }
        },
      }
    : {}

  if (memoryPrompt) taskObjective += memoryPrompt
  if (agentContextBlock?.trim()) {
    taskObjective += `\n\n${agentContextBlock.trim()}`
  }

  const repoContext = await buildAssistantSystemPrompt({
    project,
    userQuery: taskObjective,
    mode: 'ask-repo',
    includeRepo: !microRouting.minimalPrompt || allowedEditFiles.length > 0,
    repoTraceMode: microRouting.isMicroEdit ? 'minimal' : 'related',
    cloudTokenSaver: cloudSaver,
    maxRepoFiles: microRouting.isMicroEdit ? 1 : 3,
    priorityPaths:
      microRouting.targetFiles.length > 0
        ? microRouting.targetFiles
        : allowedEditFiles.slice(0, 3),
    skipRanker: microRouting.isMicroEdit,
    fixedContextTier: AGENT_CONTEXT_TIER,
  })

  const system = microRouting.minimalPrompt
    ? [
        buildToolLoopSystemPrompt(rules, { allowedEditFiles, editPolicy }),
        allowedEditFiles.length
          ? `Target file(s) only: ${allowedEditFiles.join(', ')}\nApply the smallest safe edit.`
          : repoContext.slice(0, 2500),
      ].join('\n\n')
    : [
        buildToolLoopSystemPrompt(rules, { allowedEditFiles, editPolicy }),
        repoContext,
      ].join('\n\n')

  const broadUiFocusPath = pickBroadUiFocusPath({
    allowedEditFiles,
    planPaths,
  })
  let broadUiModelStallCount = 0
  let broadUiRecoveryDiagnostics: BroadUiRecoveryDiagnostics | undefined
  let broadUiRecoveryAttempted = false

  const history: ToolLoopMessage[] = []
  const patches: AgentPatch[] = []
  const appliedPaths: string[] = []
  const suggestedCommands: string[] = []
  const seenPatchPaths = new Set<string>()

  const scopedHint = allowedEditFiles.length
    ? `\nScoped files (read ALL with read_file before any edit_file):\n${allowedEditFiles.map((p) => `- ${p}`).join('\n')}`
    : ''

  const planPaths = plan.filesLikelyChanged.map((f) => f.path).filter(Boolean)

  const useBroadUiDirectFirst =
    shouldUseBroadUiDirectGenerationFirst({
      editPolicy,
      isErrorFix,
      isMicroEdit: microRouting.isMicroEdit,
      objective: routingObjective,
      runStartedAsGreenfield,
    }) && !forceDeterministicTemplate

  const excludedPaths = parseUserExcludedPathsFromTask(objective)
  let blueprintPaths =
    opts.productBlueprintPaths ??
    (opts.scaffoldMode || shouldUseGenericScaffoldMode(objective)
      ? buildGenericProductBlueprint(objective, {
          existingPaths: fileMap?.existingPaths,
        }).broadUiDirectPaths
      : undefined)
  if (allowedEditFiles.length > 0) {
    const allow = new Set(
      allowedEditFiles.map((p) => normalizeRepoPath(p)).filter(Boolean) as string[]
    )
    const scoped = (blueprintPaths ?? []).filter((p) => {
      const n = normalizeRepoPath(p)
      return n ? allow.has(n) : false
    })
    blueprintPaths = scoped.length ? scoped : [...allowedEditFiles]
  }
  blueprintPaths = filterPathsByUserExclusions(blueprintPaths ?? [], excludedPaths)
  const existingProjectPaths = fileMap ? [...fileMap.existingPaths] : undefined

  const seed = useBroadUiDirectFirst
    ? `Goal: ${taskObjective}

Plan summary: ${plan.summary}
Edit policy: ${editPolicy.label} (broad UI — complete raw files for ${blueprintPaths?.length ? blueprintPaths.join(', ') : 'App.tsx and stylesheets'}, not tool JSON).`
    : `Goal: ${taskObjective}

Plan summary: ${plan.summary}
Edit policy: ${editPolicy.label}
Likely files: ${planPaths.join(', ') || 'unknown'}${scopedHint}
${planPaths.length ? `\nPlan checklist: touch every listed file (read_file each path before edit_file).` : ''}

Start by reading the most relevant file(s) using read_file with args.path set, then apply edits matching the edit policy.`

  if (!useBroadUiDirectFirst) {
    history.push({ role: 'assistant', content: seed })
  }

  const execBudget = getActiveAgentExecutionBudget()
  const maxToolSteps = execBudget.maxToolSteps || DEFAULT_MAX_TOOL_STEPS
  let steps = 0
  const editRecovery = new EditRetryTracker()
  if (isErrorFix) {
    editRecovery.setTargetedErrorRepairMode(true)
    editRecovery.setBlockFullRegeneration(true)
  }
  if (/FULL FILE REGENERATION IS PROHIBITED|LINE-TARGETED PATCH/i.test(taskObjective)) {
    editRecovery.setBlockFullRegeneration(true)
    editRecovery.setTargetedErrorRepairMode(true)
  }
  const parseTracker = new ParseFailureTracker()
  const modelProfile = getModelCapabilityProfile(settings.model)
  const modelQualityWarning = modelProfile.warning
  const escalatedPaths: string[] = []
  let usedDeterministicPlan = false
  let escalationMessage: string | undefined
  let parseStopped = false
  let parseStopMessage: string | undefined
  /** Carried into next model turn for cloud routing after parse failures */
  let parseConsecutiveBeforeTurn = 0
  let agentLocalFailureCount = 0

  const intel = await getRepoIntelligence(project.id)
  scheduleRepoIntelligenceRefresh(project.id)
  const workingMemory = new AgentWorkingMemory({
    objective,
    goal: objective,
    intel,
  })
  workingMemory.initPlanFiles(planPaths)

  const progression = new ToolLoopProgressionTracker(getPlanCreatePaths(plan))
  const emitProgressionStatus = () => {
    const d = progression.getDiagnostics()
    const enforced = progression.getEnforcedEditPath()
    const displayFile = enforced ?? d.currentFile
    const parts = [
      `Step ${d.currentStep}`,
      displayFile ? `file ${displayFile.split('/').pop()}` : null,
      d.lastAction ? `last ${d.lastAction}` : null,
      d.nextExpectedAction ? `next: ${d.nextExpectedAction}` : null,
    ].filter(Boolean)
    if (parts.length) {
      callbacks.onStream('status', parts.join(' · '))
    }
  }
  const repoMemoryBlock = workingMemory.buildPromptBlock()
  if (repoMemoryBlock) {
    taskObjective += `\n\n${repoMemoryBlock}`
  }
  taskObjective += `\n\n${progression.buildPromptBlock()}`

  if (planPaths.length) {
    const preloaded = await preloadReadsForEditPaths({
      projectId: project.id,
      paths: planPaths,
      workingMemory,
      log: (msg) => callbacks.onStream('status', msg),
      onPreloaded: (path, content) => progression.recordPreloadedRead(path, content),
    })
    if (!preloaded.ok && preloaded.failedPath) {
      callbacks.onStream(
        'status',
        `Could not pre-read ${preloaded.failedPath} — model must read_file before edit`
      )
    } else if (planPaths.length) {
      emitStatusStep(`Pre-read ${planPaths.length} planned file(s)`, {
        status: 'done',
        tool: 'read_file',
      })
    }
  }

  let detPlan = isErrorFix ? null : resolveDeterministicToolPlan(objective, settings)
  if (!detPlan && forceDeterministicTemplate && !isErrorFix) {
    const baseGoal = objective.split('\n\nUser follow-up:')[0].trim()
    detPlan = resolveDeterministicToolPlan(baseGoal, settings)
  }
  if (detPlan) {
    usedDeterministicPlan = true
    callbacks.onStream('status', 'Emergency fallback template used')
    emitDecision(detPlan.summary, {
      nextHint: 'Deterministic template (no model edit_file JSON)',
    })

    const detEditPaths = editPathsFromToolSteps(detPlan.steps)
    if (detEditPaths.length) {
      const preloaded = await preloadReadsForEditPaths({
        projectId: project.id,
        paths: detEditPaths,
        workingMemory,
        log: (msg) => callbacks.onStream('status', msg),
      })
      if (!preloaded.ok) {
        callbacks.onStream(
          'status',
          `Could not preload read for ${preloaded.failedPath ?? 'edit paths'}`
        )
      }
    }

    for (const planned of detPlan.steps) {
      if (!callbacks.shouldContinue()) break
      steps += 1
      const stepId = generateId()
      const runningStep = buildToolStep({
        id: stepId,
        tool: planned.tool,
        args: planned.args,
        status: 'running',
        why: planned.thought,
      })
      callbacks.onToolStep(runningStep)

      const result = await executeAgentTool({
        tool: planned.tool,
        args: planned.args,
        project,
        sessionId,
        approvalMode: mode,
        autoApplyEdits: allowToolLoopDiskApply && planned.tool === 'edit_file',
        editRecovery,
        workingMemory,
        objective,
        editPolicy,
        settings,
        stepId,
        onHydrationLog: (msg) => callbacks.onStream('status', msg),
        runCreatedFiles,
        runCreatedFilePaths,
        planScheduledCreatePaths: [...scheduledCreations],
        ...cloudToolExecuteOpts,
      })

      patchLiveStep(stepId, {
        status: result.ok ? 'success' : 'failed',
        body: result.output.slice(0, 4000),
      })

      if (result.patch && !seenPatchPaths.has(result.patch.path)) {
        seenPatchPaths.add(result.patch.path)
        patches.push(result.patch)
        if (result.applied) appliedPaths.push(result.patch.path)
      }

      if (planned.done || planned.tool === 'done') break
    }

    return {
      patches,
      suggestedCommands,
      steps,
      appliedPaths,
      escalatedPaths: escalatedPaths.length ? escalatedPaths : undefined,
      escalationMessage,
    }
  }

  let broadUiDirectGenerationAttempted = false

  if (useBroadUiDirectFirst && callbacks.shouldContinue()) {
    broadUiDirectGenerationAttempted = true
    callbacks.onStream('status', 'Broad UI: generating complete files (direct, not tool JSON)')
    const direct = await runBroadUiDirectFileGeneration({
      project,
      settings,
      sessionId,
      objective,
      repoPath: opts.repoPath,
      greenfieldChildProjectCwd: opts.greenfieldChildProjectCwd,
      allowedEditFiles,
      scaffoldMode: opts.scaffoldMode,
      runStartedAsGreenfield,
      greenfieldPlan: opts.greenfieldPlan,
      productBlueprintPaths: blueprintPaths,
      planLikelyPaths: planPaths,
      existingProjectPaths,
      excludedPaths,
      approvalMode,
      workingMemory,
      runCreatedFiles,
      runCreatedFilePaths,
      allowDiskApply: allowToolLoopDiskApply,
      onStream: (type, msg) => callbacks.onStream(type, msg),
      onDiagnostic: (msg) => {
        toolCtx.onPolicyDiagnostic(msg)
        callbacks.onStream('status', msg)
      },
    })
    steps += direct.steps
    for (const patch of direct.patches) {
      if (!seenPatchPaths.has(patch.path)) {
        seenPatchPaths.add(patch.path)
        patches.push(patch)
      }
    }
    for (const p of direct.appliedPaths) {
      if (!appliedPaths.includes(p)) appliedPaths.push(p)
    }
    for (const cmd of defaultCommandsAfterBroadUiDirectGen(objective)) {
      if (!suggestedCommands.includes(cmd)) suggestedCommands.push(cmd)
    }

    if (direct.ok) {
      return {
        patches,
        suggestedCommands,
        steps,
        appliedPaths,
        broadUiDirectGeneration: true,
        escalatedPaths: escalatedPaths.length ? escalatedPaths : undefined,
        escalationMessage,
        warnings: direct.warnings?.length ? direct.warnings : undefined,
      }
    }

    if (direct.partialApplied && patches.length > 0) {
      const partialMsg =
        direct.partialAppliedReason ??
        `Broad UI direct generation partially applied: ${appliedPaths.join(', ')}`
      callbacks.onStream('status', partialMsg.slice(0, 280))
      const scopedAppFollowUp = isScopedAppShellFollowUp(objective, allowedEditFiles)
      if (!isGreenfieldCreatePrompt(objective) || scopedAppFollowUp) {
        return {
          patches,
          suggestedCommands,
          steps,
          appliedPaths,
          partialApplied: scopedAppFollowUp ? !direct.ok : true,
          partialAppliedReason: partialMsg,
          broadUiDirectGeneration: true,
          escalatedPaths: escalatedPaths.length ? escalatedPaths : undefined,
          escalationMessage,
        }
      }
      callbacks.onStream(
        'status',
        'Greenfield incomplete — all planned files must be applied before continuing.'
      )
    }

    const failMsg =
      direct.failureReason ??
      `${FAILED_NO_FULL_CONTENT_REASON}. Providers tried: ${direct.providersTried.join(', ')}.`
    callbacks.onStream('status', failMsg.slice(0, 280))
    return {
      patches,
      suggestedCommands,
      steps,
      appliedPaths,
      parseStopped: true,
      parseStopMessage: failMsg,
      failedNoFullContent: patches.length === 0,
      failedNoFullContentReason: failMsg,
      failedNoEdits: patches.length === 0,
      failedNoEditsReason: failMsg,
      suggestedRecoveryAction: FAILED_NO_FULL_CONTENT_SUGGESTION,
      broadUiDirectGeneration: true,
    }
  }

  while (steps < maxToolSteps && callbacks.shouldContinue()) {
    steps += 1

    const retrievalBlock = await buildTurnRetrievalBlock(project.id, objective, {
      excludePaths: appliedPaths,
    })
    if (retrievalBlock) {
      callbacks.onStream('status', 'Retrieval context refreshed')
    }

    const messages: ChatCompletionMessage[] = [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          taskObjective,
          retrievalBlock ? `\n${retrievalBlock}\n` : '',
          '',
          'Conversation:',
          ...history.map((h) =>
            h.role === 'tool'
              ? `[${h.tool} result]\n${h.content.slice(0, 3500)}`
              : h.content
          ),
          '',
          buildEditFileTurnReminderForRun(editPolicy),
          '',
          STRICT_TOOL_ONLY_REMINDER,
          '',
          TOOL_JSON_EXAMPLES,
          '',
          'Respond with the next single tool JSON object only (no prose).',
        ].join('\n'),
      },
    ]

    emitHeartbeat('Thinking…')
    const progressLabel = getPlanProgressLabel(plan, steps)
    if (progressLabel) {
      emitStatusStep(progressLabel, { status: 'running', tool: 'grep', why: 'Choosing next action…' })
    }
    callbacks.onStream('action', `Step ${steps}: deciding next action…`)

    let raw: string
    const chatOpts = {
      mode: 'ask-repo' as const,
      format: 'json' as const,
      temperature: 0.15,
      numPredict: AGENT_TOOL_NUM_PREDICT,
      requestKind: 'tool_loop' as const,
      broadRebuild: !microRouting.isMicroEdit && editPolicy.kind === 'broad_rebuild',
      multiFile: !microRouting.isMicroEdit && planPaths.length > 1,
      parseRecovery: parseConsecutiveBeforeTurn >= 2,
      localFailureCount: agentLocalFailureCount,
      cloudTask: objective,
      cloudTargetFiles: microRouting.targetFiles.length
        ? microRouting.targetFiles
        : allowedEditFiles.slice(0, 3),
      isCloudRetry: agentLocalFailureCount > 0 || parseConsecutiveBeforeTurn > 0,
      needsDomVerification: /verify|preview|dom|rendered|visible/i.test(objective),
    }
    try {
      const chatCall = () => completeChatForAgent(settings, messages, chatOpts)
      raw =
        editPolicy.kind === 'broad_rebuild'
          ? await completeChatWithBroadUiStallGuard(chatCall)
          : await chatCall()
      clearHeartbeat()
    } catch (e) {
      clearHeartbeat()
      if (e instanceof BroadUiModelStallError && editPolicy.kind === 'broad_rebuild') {
        broadUiModelStallCount += 1
        callbacks.onStream('status', 'model stalled waiting for fullContent')
        emitBroadUiFullContentRetryDiagnostics(broadUiFocusPath, toolCtx.onPolicyDiagnostic)
        if (broadUiModelStallCount >= MAX_BROAD_UI_MODEL_STALLS) {
          const recovery = await attemptBroadUiFullContentRecovery({
            project,
            settings,
            sessionId,
            objective,
            paths: broadUiRecoveryTargetPaths(allowedEditFiles, new Set(appliedPaths)),
            alreadyApplied: new Set(appliedPaths),
            fullContentStallCount: broadUiModelStallCount,
            approvalMode,
            workingMemory,
            runCreatedFiles,
            runCreatedFilePaths,
            allowDiskApply: allowToolLoopDiskApply,
            onStream: (type, msg) => callbacks.onStream(type, msg),
            onDiagnostic: toolCtx.onPolicyDiagnostic,
          })
          broadUiRecoveryAttempted = true
          broadUiRecoveryDiagnostics = recovery.diagnostics
          steps += recovery.steps
          for (const patch of recovery.patches) {
            if (!seenPatchPaths.has(patch.path)) {
              seenPatchPaths.add(patch.path)
              patches.push(patch)
            }
          }
          for (const p of recovery.appliedPaths) {
            if (!appliedPaths.includes(p)) appliedPaths.push(p)
          }
          if (recovery.ok) {
            broadUiModelStallCount = 0
            callbacks.onStream('status', 'Broad UI recovery applied edits from direct completion')
            continue
          }
          parseStopped = true
          parseStopMessage =
            recovery.failedNoEditsReason ??
            `${FAILED_NO_EDITS_REASON} on ${broadUiFocusPath}. ${FAILED_NO_EDITS_SUGGESTION}`
          callbacks.onStream('status', parseStopMessage)
          callbacks.onToolStep(
            buildToolStep({
              tool: 'done',
              args: { summary: parseStopMessage },
              status: 'failed',
              body: parseStopMessage,
              isStatus: true,
            })
          )
          break
        }
        const stallPrompt = buildBroadUiFullContentStrictRetryPrompt({
          path: broadUiFocusPath,
          stallAttempt: broadUiModelStallCount,
        })
        callbacks.onStream('retry', 'Broad UI stall — stricter fullContent prompt')
        history.push({
          role: 'tool',
          tool: 'read_file',
          content: stallPrompt,
        })
        continue
      }
      if (e instanceof RunPausedForLaterError) throw e
      if (e instanceof OpenRouterModelUnavailableError) throw e
      if (isCloudRateLimitError(e)) throw e
      const msg = e instanceof Error ? e.message : 'Model error'
      callbacks.onStream('status', msg)
      break
    }

    const extract = extractAndRepairToolJson(raw)
    const parsed = parseTurnFromExtract(extract)
    if (!parsed) {
      const invalidName = extractInvalidToolName(raw)
      if (invalidName) {
        parseTracker.resetConsecutive()
        recordToolLoopTurn(settings.model, 'parse_ok')
        history.push({
          role: 'tool',
          tool: 'read_file',
          content: unknownToolRetryMessage(invalidName),
        })
        continue
      }

      const stats = parseTracker.recordFailure(extract.shape)
      parseConsecutiveBeforeTurn = stats.consecutive
      if (extract.shape.kind === 'prose' || extract.shape.kind === 'markdown') {
        recordToolLoopTurn(settings.model, 'prose_response')
      } else if (extract.shape.kind === 'tsx_code') {
        recordToolLoopTurn(settings.model, 'tsx_instead_of_json')
      }
      recordToolLoopTurn(settings.model, 'parse_fail')

      const rawPreview = raw.trim().slice(0, 1200)
      const liveProfile = getModelCapabilityProfile(settings.model, {
        parseFailuresThisRun: stats.total,
        consecutiveParseFailures: stats.consecutive,
      })

      emitParseFailureStep({
        rawPreview,
        consecutive: stats.consecutive,
        total: stats.total,
        maxTotal: MAX_PARSE_FAILURES_PER_RUN,
        modelWarning: liveProfile.warning ?? modelQualityWarning,
        stopped: stats.hitConsecutiveCap || stats.hitTotalCap,
      })

      if (stats.shouldUseGuidedMode && !usedDeterministicPlan) {
        const fallback = resolveDeterministicToolPlan(objective, settings)
        if (fallback) {
          usedDeterministicPlan = true
          callbacks.onStream('status', 'Emergency fallback template used')
          const fallbackPaths = editPathsFromToolSteps(fallback.steps)
          if (fallbackPaths.length) {
            await preloadReadsForEditPaths({
              projectId: project.id,
              paths: fallbackPaths,
              workingMemory,
              log: (msg) => callbacks.onStream('status', msg),
            })
          }
          for (const planned of fallback.steps) {
            steps += 1
            const result = await executeAgentTool({
              tool: planned.tool,
              args: planned.args,
              project,
              sessionId,
              approvalMode: mode,
              autoApplyEdits: allowToolLoopDiskApply && planned.tool === 'edit_file',
              editRecovery,
              workingMemory,
              objective,
              editPolicy,
              settings,
              onHydrationLog: (msg) => callbacks.onStream('status', msg),
              runCreatedFiles,
              runCreatedFilePaths,
              planScheduledCreatePaths: [...scheduledCreations],
              ...cloudToolExecuteOpts,
            })
            if (result.patch && !seenPatchPaths.has(result.patch.path)) {
              seenPatchPaths.add(result.patch.path)
              patches.push(result.patch)
              if (result.applied) appliedPaths.push(result.patch.path)
            }
            if (planned.done || planned.tool === 'done') break
          }
          break
        }
      }

      if (stats.hitConsecutiveCap || stats.hitTotalCap) {
        parseStopped = true
        parseStopMessage = buildParseCapExceededMessage(stats.total, liveProfile)
        parseStopMessage += `\n\n${formatTelemetrySummary(settings.model)}`

        callbacks.onToolStep(
          buildToolStep({
            tool: 'done',
            args: { summary: parseStopMessage },
            status: 'failed',
            body: parseStopMessage,
            isStatus: true,
          })
        )
        callbacks.onStream('status', parseStopMessage)
        break
      }

      const parseRepairContent = buildParseRepairPrompt({
        consecutive: stats.consecutive,
        total: stats.total,
        rawPreview,
        modelWarning: liveProfile.warning ?? modelQualityWarning,
        shape: extract.shape,
      })
      emitParseFailureStep({
        rawPreview: rawPreview.slice(0, 1200),
        consecutive: stats.consecutive,
        total: stats.total,
        maxTotal: MAX_PARSE_FAILURES_PER_RUN,
        modelWarning: liveProfile.warning ?? modelQualityWarning,
      })
      callbacks.onStream('retry', `Tool JSON parse failed (${stats.consecutive} consecutive)`)
      history.push({
        role: 'assistant',
        content: `[TOOL_JSON_PARSE_REPAIR]\n${parseRepairContent}`,
      })
      continue
    }

    parseTracker.resetConsecutive()
    parseConsecutiveBeforeTurn = 0
    recordToolLoopTurn(settings.model, 'parse_ok')

    const { turn, aliasedFrom } = parsed

    if (aliasedFrom) {
      callbacks.onStream('action', `Mapped ${aliasedFrom} → ${turn.tool}`)
    }

    if (turn.thought) {
      emitDecision(turn.thought, { nextHint: `Next: ${turn.tool}` })
      callbacks.onStream('action', turn.thought)
    }

    const validated = validateToolArgs(turn.tool, turn.args, toolCtx)
    if (!validated.ok) {
      recordToolLoopTurn(settings.model, 'malformed_args')
      const retryMsg = toolValidationRetryMessage(validated.message)
      callbacks.onStream('retry', validated.message.slice(0, 160))
      emitDecision(validated.message.slice(0, 120), { nextHint: 'Fix args and retry' })
      const errStep = buildToolStep({
        tool: turn.tool,
        args: turn.args,
        status: 'failed',
        body: validated.message,
      })
      callbacks.onToolStep(errStep)
      history.push({
        role: 'tool',
        tool: turn.tool,
        content: retryMsg,
      })
      continue
    }

    turn.args = validated.args

    const progressionRoute = applyProgressionRoute(turn.tool, turn.args, progression)

    if (progressionRoute.action === 'force_edit_turn' && progressionRoute.path) {
      const forcedPath = progressionRoute.path
      progression.setEnforcedEditPath(forcedPath)
      recordToolLoopTurn(settings.model, 'malformed_args')
      const fallbacks = await resolveProgressionFallbackEdits({
        objective,
        projectId: project.id,
        path: forcedPath,
        progression,
        settings,
      })
      if (fallbacks?.length) {
        callbacks.onStream('status', 'Emergency fallback template used')
        callbacks.onStream(
          'status',
          `Progression router: applying ${fallbacks.length} fallback edit(s) (broad UI rebuild)`
        )
        emitDecision('Progression fallback full rewrite', {
          nextHint: fallbacks.map((f) => String(f.args.path)).join(', '),
        })
        for (const fb of fallbacks) {
          if (!callbacks.shouldContinue()) break
          steps += 1
          const fbPath = String(fb.args.path ?? '')
          const stepId = generateId()
          const runningStep = buildToolStep({
            id: stepId,
            tool: 'edit_file',
            args: fb.args,
            status: 'running',
            why: 'Progression fallback — model skipped edit_file',
          })
          callbacks.onToolStep(runningStep)
          const result = await executeAgentTool({
            tool: 'edit_file',
            args: fb.args,
            project,
            sessionId,
            approvalMode: mode,
            autoApplyEdits: allowToolLoopDiskApply,
            editRecovery,
            workingMemory,
            objective,
            editPolicy,
            settings,
            stepId,
            onHydrationLog: (msg) => callbacks.onStream('status', msg),
            runCreatedFiles,
            runCreatedFilePaths,
            planScheduledCreatePaths: [...scheduledCreations],
            ...cloudToolExecuteOpts,
          })
          patchLiveStep(stepId, {
            status: result.ok ? 'success' : 'failed',
            body: result.output.slice(0, 4000),
          })
          progression.recordAfterTool('edit_file', fb.args, { ok: result.ok })
          if (result.ok && result.patch?.path) {
            persistRunCreatedForRun(result.patch.path, runCreatedFiles)
            if (!seenPatchPaths.has(result.patch.path)) {
              seenPatchPaths.add(result.patch.path)
              patches.push(result.patch)
            }
          }
          history.push({
            role: 'tool',
            tool: 'edit_file',
            content: result.output.slice(0, 4000),
          })
          if (!result.ok) {
            callbacks.onStream('retry', `Fallback edit failed on ${fbPath}`)
          }
        }
        emitProgressionStatus()
        continue
      }

      const stored = progression.getLastReadContent(forcedPath)
      const body =
        progressionRoute.forcedEditPrompt ??
        buildStrictEditFilePrompt(
          forcedPath,
          stored ?? (await loadPathContent(project.id, forcedPath)) ?? ''
        )
      callbacks.onStream('status', `Progression router: forced edit_file on ${forcedPath}`)
      emitDecision('Forced edit_file turn', {
        nextHint: `edit_file ${forcedPath} — read_file blocked`,
      })
      emitProgressionStatus()
      history.push({
        role: 'tool',
        tool: 'read_file',
        content: progressionRoute.message ?? 'read_file blocked — edit_file required',
      })
      history.push({ role: 'assistant', content: body })
      continue
    }

    if (progressionRoute.action === 'coerce' && progressionRoute.tool && progressionRoute.args) {
      const coercedPath =
        progressionRoute.path ??
        (typeof progressionRoute.args.path === 'string' ? progressionRoute.args.path : undefined)
      if (coercedPath) progression.setEnforcedEditPath(coercedPath)
      recordToolLoopTurn(settings.model, 'malformed_args')
      callbacks.onStream(
        'status',
        `Progression router: read_file → edit_file on ${coercedPath ?? 'target file'}`
      )
      emitDecision('Progression router enforced edit_file', {
        nextHint: progression.getNextExpectedAction(coercedPath ?? null),
      })
      emitProgressionStatus()
      history.push({
        role: 'assistant',
        content: `[PROGRESSION_ROUTER]\n${progressionRoute.message ?? ''}\n\n${progression.buildPromptBlock()}`,
      })
      turn.tool = progressionRoute.tool
      turn.args = progressionRoute.args
      const coercedValidation = validateToolArgs(turn.tool, turn.args, toolCtx)
      if (!coercedValidation.ok) {
        callbacks.onStream('retry', coercedValidation.message.slice(0, 160))
        history.push({
          role: 'tool',
          tool: 'edit_file',
          content: coercedValidation.message,
        })
        continue
      }
      turn.args = coercedValidation.args
    } else if (progressionRoute.action === 'reject') {
      const readPath =
        turn.tool === 'read_file' && typeof turn.args?.path === 'string'
          ? turn.args.path
          : undefined
      const retryMsg = `${progressionRoute.message}\n\n${progression.buildPromptBlock()}`
      recordToolLoopTurn(settings.model, 'malformed_args')
      callbacks.onStream('retry', (progressionRoute.message ?? '').slice(0, 180))
      emitDecision('Tool loop progression guard', {
        nextHint: progression.getNextExpectedAction(readPath ?? null),
      })
      emitProgressionStatus()
      const errStep = buildToolStep({
        tool: turn.tool,
        args: turn.args,
        status: 'failed',
        body: progressionRoute.message,
        nextHint: progression.getNextExpectedAction(readPath ?? null),
      })
      callbacks.onToolStep(errStep)
      history.push({
        role: 'tool',
        tool: turn.tool,
        content: retryMsg,
      })
      if (progression.stalled || progressionRoute.stalled) {
        callbacks.onStream('status', progression.stallReason ?? 'Tool loop stalled')
        break
      }
      continue
    }

    if (turn.done || turn.tool === 'done') {
      callbacks.onStream('status', 'Agent finished tool loop')
      break
    }

    const toolPath =
      typeof turn.args?.path === 'string'
        ? turn.args.path
        : typeof turn.args?.file === 'string'
          ? turn.args.file
          : undefined
    const progressPath =
      progression.getEnforcedEditPath() ??
      (toolPath ? normalizeRepoPath(toolPath) || toolPath : undefined)
    const actionLabel = getPlanProgressLabel(plan, steps, turn.tool, progressPath)
    if (actionLabel) {
      emitStatusStep(actionLabel, {
        status: 'running',
        tool: turn.tool,
        why: turn.thought?.slice(0, 200),
      })
    }

    const stepId = generateId()
    const runningStep = buildToolStep({
      id: stepId,
      tool: turn.tool,
      args: turn.args,
      status: 'pending',
      why: turn.thought ?? actionLabel ?? undefined,
    })
    if (aliasedFrom) {
      runningStep.summary = `${runningStep.summary.replace(/…$/, '')} (${aliasedFrom})…`
    }
    callbacks.onToolStep(runningStep)
    patchLiveStep(stepId, { status: 'running' })

    const result = await executeAgentTool({
      tool: turn.tool,
      args: turn.args,
      project,
      sessionId,
      approvalMode: mode,
      autoApplyEdits: allowToolLoopDiskApply && turn.tool === 'edit_file',
      editRecovery,
      workingMemory,
      objective,
      editPolicy,
      settings,
      stepId,
      onHydrationLog: (msg) => callbacks.onStream('status', msg),
      runCreatedFiles,
      runCreatedFilePaths,
      planScheduledCreatePaths: [...scheduledCreations],
      ...cloudToolExecuteOpts,
    })

    if (result.ok && result.patch?.path) {
      persistRunCreatedForRun(result.patch.path, runCreatedFiles)
    }

    if (
      result.validationFailed &&
      turn.tool === 'edit_file' &&
      (turn.args?.progressionCoerced === true || turn.args?.progressionFallback === true)
    ) {
      const filePath = String(turn.args?.path ?? '')
      const fallbacks = await resolveProgressionFallbackEdits({
        objective,
        projectId: project.id,
        path: filePath,
        progression,
        settings,
      })
      if (fallbacks?.length) {
        callbacks.onStream('status', 'Emergency fallback template used')
        callbacks.onStream('status', `Coerced edit invalid — applying progression fallback`)
        for (const fb of fallbacks) {
          const fbResult = await executeAgentTool({
            tool: 'edit_file',
            args: fb.args,
            project,
            sessionId,
            approvalMode: mode,
            autoApplyEdits: allowToolLoopDiskApply,
            editRecovery,
            workingMemory,
            objective,
            editPolicy,
            settings,
            onHydrationLog: (msg) => callbacks.onStream('status', msg),
            runCreatedFiles,
            runCreatedFilePaths,
            planScheduledCreatePaths: [...scheduledCreations],
            ...cloudToolExecuteOpts,
          })
          progression.recordAfterTool('edit_file', fb.args, { ok: fbResult.ok })
          history.push({
            role: 'tool',
            tool: 'edit_file',
            content: fbResult.output.slice(0, 4000),
          })
          if (fbResult.ok && fbResult.patch) {
            if (!seenPatchPaths.has(fbResult.patch.path)) {
              seenPatchPaths.add(fbResult.patch.path)
              patches.push(fbResult.patch)
            }
          }
        }
        emitProgressionStatus()
        continue
      }
    }

    if (result.validationFailed && turn.tool === 'edit_file') {
      const filePath = String(turn.args?.path ?? '')
      const retryCount = editRecovery.getRetryCount(filePath)
      const issueLines =
        result.validationDetails != null
          ? formatValidationIssueLines(result.validationDetails)
          : [result.output.split('\n')[0] ?? 'Validation failed']

      const currentStrategy = editRecovery.getCurrentStrategy(filePath)
      const strategyLabel = editRecovery.getStrategyLabel(filePath)
      const attempted = editRecovery.getAttemptedStrategies(filePath)
      const retryWhy =
        attempted.length > 0
          ? `Switching strategy — already tried: ${attempted.join(', ')}`
          : strategyLabel
      const retryHint = strategyLabel
      emitDecision(retryWhy, {
        nextHint: `Attempt ${retryCount}/${MAX_EDIT_VALIDATION_RETRIES} · ${currentStrategy}`,
      })
      patchLiveStep(stepId, {
        why: retryWhy,
        editStrategy: currentStrategy,
        retryDebug: editRecovery.getStrategySnapshot(filePath, objective),
      })
      const jsxHint = issueLines.find((l) => /jsx|fragment|paren|brace|too large/i.test(l))
      if (jsxHint) {
        emitDecision('Found JSX structure issue', { nextHint: strategyLabel })
      }

      if (!result.escalateToUser) {
        emitValidationFailedStep({
          path: filePath,
          issues: issueLines,
          retryCount,
          maxRetries: MAX_EDIT_VALIDATION_RETRIES,
          retrying: true,
          strategy: currentStrategy,
        })
      }

      patchLiveStep(stepId, {
        status: result.escalateToUser ? 'failed' : 'retrying',
        body: result.output.slice(0, 4000),
        nextHint: result.escalateToUser ? 'Needs your help' : retryHint,
        editStrategy: currentStrategy,
      })

      if (result.escalateToUser) {
        escalationMessage = result.output.slice(0, 2000)
        if (filePath && !escalatedPaths.includes(filePath)) {
          escalatedPaths.push(filePath)
        }
        callbacks.onStream(
          'status',
          `Edit validation failed on ${filePath} — needs your help`
        )
        history.push({
          role: 'tool',
          tool: 'edit_file',
          content: result.output.slice(0, 4000),
        })
        break
      }

      emitDecision(editRecovery.getStrategyLabel(filePath), {
        nextHint: editRecovery.getStrategyLabel(filePath),
      })
      agentLocalFailureCount += 1
      if (!editRecovery.shouldBlockSurgicalRetry(filePath, objective)) {
        callbacks.onStream('retry', `Validation failed on ${filePath} — retrying fix…`)
      }
      history.push({
        role: 'tool',
        tool: 'edit_file',
        content: result.output.slice(0, 4000),
      })
      continue
    }

    if (result.patch?.summary) {
      patchLiveStep(stepId, { patchSummary: result.patch.summary })
    }

    if (result.patch?.path && result.applied) {
      void openEditedFileInEditor(project.id, result.patch.path)
    }

    if (turn.tool === 'run_terminal') {
      callbacks.onStream('terminal', result.output.slice(-280))
    } else if (turn.tool === 'edit_file' && result.ok) {
      callbacks.onStream('edit', result.output)
    } else if (!result.ok) {
      patchLiveStep(stepId, {
        status: 'failed',
        body: result.output.slice(0, 4000),
      })
      callbacks.onStream('retry', result.output.slice(0, 120))
    }

    progression.recordAfterTool(turn.tool, turn.args, {
      ok: result.ok,
      contentHash: result.readContentHash,
      readContent: result.readContentPreview,
      command:
        turn.tool === 'run_terminal' && turn.args?.command
          ? String(turn.args.command)
          : undefined,
    })
    emitProgressionStatus()

    if (progression.stalled) {
      callbacks.onStream('status', progression.stallReason ?? 'Tool loop stalled')
      history.push({
        role: 'tool',
        tool: turn.tool,
        content: `${progression.stallReason}\n\n${progression.buildPromptBlock()}\n\nReplan: use edit_file on files you already read, then verify.`,
      })
      break
    }

    history.push({
      role: 'tool',
      tool: turn.tool,
      content: result.output.slice(0, 4000),
    })

    if (!result.ok && turn.tool !== 'edit_file') {
      continue
    }
    if (!result.ok) {
      continue
    }

    if (result.patch && !seenPatchPaths.has(result.patch.path)) {
      seenPatchPaths.add(result.patch.path)
      patches.push(result.patch)
      if (result.applied) appliedPaths.push(result.patch.path)
    }

    if (turn.tool === 'run_terminal' && turn.args?.command) {
      const cmd = String(turn.args.command)
      if (!suggestedCommands.includes(cmd)) suggestedCommands.push(cmd)
    }
  }

  if (
    editPolicy.kind === 'broad_rebuild' &&
    appliedPaths.length === 0 &&
    !parseStopped &&
    !broadUiRecoveryAttempted &&
    !broadUiDirectGenerationAttempted &&
    steps > 0
  ) {
    const recovery = await attemptBroadUiFullContentRecovery({
      project,
      settings,
      sessionId,
      objective,
      paths: broadUiRecoveryTargetPaths(allowedEditFiles, new Set(appliedPaths)),
      alreadyApplied: new Set(appliedPaths),
      fullContentStallCount: broadUiModelStallCount,
      approvalMode,
      workingMemory,
      runCreatedFiles,
      runCreatedFilePaths,
      allowDiskApply: allowToolLoopDiskApply,
      onStream: (type, msg) => callbacks.onStream(type, msg),
      onDiagnostic: toolCtx.onPolicyDiagnostic,
    })
    broadUiRecoveryAttempted = true
    broadUiRecoveryDiagnostics = recovery.diagnostics
    steps += recovery.steps
    for (const patch of recovery.patches) {
      if (!seenPatchPaths.has(patch.path)) {
        seenPatchPaths.add(patch.path)
        patches.push(patch)
      }
    }
    for (const p of recovery.appliedPaths) {
      if (!appliedPaths.includes(p)) appliedPaths.push(p)
    }
    if (!recovery.ok) {
      parseStopped = true
      parseStopMessage =
        recovery.failedNoEditsReason ??
        `${FAILED_NO_EDITS_REASON}. ${FAILED_NO_EDITS_SUGGESTION}`
    }
  }

  const failedNoEdits =
    editPolicy.kind === 'broad_rebuild' &&
    appliedPaths.length === 0 &&
    (parseStopped || steps > 0)

  return {
    patches,
    suggestedCommands,
    steps,
    appliedPaths,
    escalatedPaths: escalatedPaths.length ? escalatedPaths : undefined,
    escalationMessage,
    parseStopped: parseStopped || undefined,
    parseStopMessage,
    progressionStalled: progression.stalled || undefined,
    progressionStallMessage: progression.stallReason ?? undefined,
    failedNoEdits: failedNoEdits && appliedPaths.length === 0 ? true : undefined,
    failedNoEditsReason:
      failedNoEdits && appliedPaths.length === 0
        ? parseStopMessage ?? FAILED_NO_EDITS_REASON
        : undefined,
    suggestedRecoveryAction:
      failedNoEdits && appliedPaths.length === 0 ? FAILED_NO_EDITS_SUGGESTION : undefined,
    broadUiRecovery: broadUiRecoveryDiagnostics,
  }
}
