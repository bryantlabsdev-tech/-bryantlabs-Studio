import type { AppSettings } from '@/types'
import type { AgentPlan } from '@/types/agent'
import { applyAgentProviderOverride, completeChatForAgent } from '@/lib/agent/agent-ai'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'
import { AGENT_CONTEXT_TIER } from '@/lib/agent/agent-behavior'
import type { ProjectProfile } from '@/types'
import {
  buildIndexedPathsPromptBlock,
  groundAgentPlanAsync,
  loadIndexedPathCatalog,
  PlanPathGroundingError,
  validatePlanPaths,
} from '@/lib/agent/paths'
import {
  buildProjectFileMap,
  buildProjectFileMapPromptBlock,
  createEmptyPlanDiscoveryDiagnostics,
  recordDiscoveredFiles,
  type PlanDiscoveryDiagnostics,
} from '@/lib/agent/project-file-map'
import {
  buildPlanningModePromptNote,
  inferPlanningMode,
} from '@/lib/agent/planning-mode'
import {
  buildGenericProductBlueprint,
  mergeBlueprintIntoPlan,
} from '@/lib/agent/generic-product-blueprint'
import { applyGreenfieldStreamOptions } from '@/lib/agent/greenfield-run-policy'
import {
  isGreenfieldCreatePrompt,
  shouldEnableScaffoldMode,
} from '@/lib/agent/greenfield-detection'
import {
  AgentStageTimeoutError,
  resolvePlanningChatTimeoutMs,
  LOG_PLANNING_TIMEOUT,
  LOG_PLANNING_TIMEOUT_TIMER_STARTED,
  runTimedStage,
} from '@/lib/agent/agent-stage-timeout'
import { buildDeterministicGreenfieldAgentPlan } from '@/lib/agent/deterministic-greenfield-agent-plan'
import type { GreenfieldAppPlan } from '@/lib/agent/greenfield-planner'
import { detectWorkspaceStack } from '@/lib/agent/workspace-stack'
import {
  buildPlanClassificationDiagnostics,
  formatPlanValidationRetryNote,
  normalizePlanWithClassification,
  validatePlannerFileReferences,
} from '@/lib/agent/plan-classification'
import {
  buildPlanGroundingFailureMessage,
  buildPlanRetrievalGroundingBlock,
} from '@/lib/agent/plan-grounding'
import { rankRetrievalHits } from '@/lib/agent/retrieval-context'
import {
  GROQ_PLAN_JSON_STRICT_REMINDER,
  GROQ_PLAN_PARSE_FAILURE_HEADLINE,
  GROQ_PLAN_SYSTEM_JSON_RULES,
  parseAgentPlanFromGroqResponse,
} from '@/lib/agent/groq-plan-parse'
import {
  buildFallbackPlanFromTask,
  parseAgentPlanFromResponse,
  PLAN_JSON_STRICT_REMINDER,
  type PlanParseAttempt,
} from '@/lib/agent/plan-parse'
import {
  isSubstantiveUserPrompt,
  logPlannerInvoked,
  logPlannerSkipped,
} from '@/lib/agent/user-prompt'
import { resolveProviderForRequest } from '@/lib/ai/router'
import type { AIProviderId, StreamOptions } from '@/lib/ai/types'
import {
  sanitizePlannerRawPreview,
  truncatePlannerRaw,
  type PlannerParseDiagnosticsState,
} from '@/lib/ai/planner-parse-diagnostics'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import {
  buildMicroEditPlan,
  detectMicroEditTask,
  isCloudTokenSaverEnabled,
} from '@/lib/ai/cloud-token-saver'

export { PlanPathGroundingError } from '@/lib/agent/paths'
export type { PlanDiscoveryDiagnostics } from '@/lib/agent/project-file-map'
import {
  buildErrorFixBatchPlanPromptNote,
  buildErrorFixPlanPromptNote,
  constrainPlanToErrorFixTarget,
  constrainPlanToErrorFixTargets,
  type ErrorFixTarget,
} from '@/lib/agent/error-fix-target'
import {
  constrainPlanToUserPaths,
  parseUserAllowedPathsFromTask,
  resolveUserScopedPaths,
  buildUserFileScopePromptNote,
} from '@/lib/agent/user-file-scope'

const PLAN_SCHEMA = `{
  "summary": "string",
  "read_existing_files": ["src/App.tsx"],
  "edit_existing_files": ["src/index.css"],
  "create_new_files": ["src/components/CounterControls.tsx"],
  "steps": [{"order": number, "title": "string", "description": "string", "files": ["path"]}],
  "filesLikelyChanged": [{"path": "string", "reason": "string", "risk": "low|medium|high", "newFile": false}],
  "risks": ["string"],
  "approvalQuestion": "string"
}`

function buildPlanStreamOptions(
  settings: AppSettings,
  task: string,
  scaffoldMode = false
): StreamOptions {
  const override = useAgentRunStore.getState().activeRun?.selectedProviderOverride
  const micro = detectMicroEditTask(task)
  const base = applyAgentProviderOverride(
    {
      mode: 'ask-repo',
      requestKind: micro.isMicroEdit ? 'patch' : 'plan',
      multiFile: !micro.isMicroEdit || scaffoldMode,
      broadRebuild:
        scaffoldMode ||
        (!micro.isMicroEdit &&
          /dashboard|full (ui|app|component)|rebuild|from scratch|new page|build\s+.+\s+app/i.test(
            task
          )),
      format: 'json',
      cloudTask: task,
      cloudTargetFiles: micro.targetFiles,
    },
    override
  )
  return applyGreenfieldStreamOptions(base, { scaffoldMode, settings })
}

function resolvePlanProviderId(settings: AppSettings, planOpts: StreamOptions): AIProviderId {
  return resolveProviderForRequest(settings, planOpts).resolution.providerId
}

function parsePlanResponse(
  raw: string,
  providerId: AIProviderId,
  repair = false
): PlanParseAttempt {
  if (providerId === 'groq') {
    return parseAgentPlanFromGroqResponse(raw, { repair })
  }
  return parseAgentPlanFromResponse(raw, { repair })
}

function buildPlanPrompt(
  task: string,
  isErrorFix: boolean,
  indexedBlock: string,
  fileMapBlock: string,
  planningModeNote: string,
  retrievalBlock: string,
  retryNote?: string,
  errorFixTarget?: ErrorFixTarget,
  errorFixTargets?: ErrorFixTarget[],
  userScopeNote?: string,
  jsonStrictNote?: string,
  isGroq = false
): string {
  const modeLabel = isErrorFix ? 'ERROR FIX' : 'AGENT BUILDER'
  const retry = retryNote
    ? `\n\nREPLAN REQUIRED:\n${retryNote}\nUse ONLY paths from INDEXED REPOSITORY PATHS.`
    : ''
  const jsonNote = jsonStrictNote ? `\n\n${jsonStrictNote}` : ''
  const groqRules = isGroq
    ? `\n\n${GROQ_PLAN_SYSTEM_JSON_RULES}`
    : ''
  const targetNote =
    isErrorFix && errorFixTargets && errorFixTargets.length > 1
      ? buildErrorFixBatchPlanPromptNote(errorFixTargets)
      : isErrorFix && errorFixTarget
        ? buildErrorFixPlanPromptNote(errorFixTarget)
        : ''

  return `${modeLabel} — Create an implementation PLAN only. Do NOT write code patches yet.
${targetNote}${userScopeNote ?? ''}

User task:
${task}

${indexedBlock}

${fileMapBlock}
${planningModeNote}

${retrievalBlock}

Output ONLY valid JSON matching this schema (no markdown outside JSON):
${PLAN_SCHEMA}

Rules:
- Classify EVERY path in read_existing_files, edit_existing_files, or create_new_files (required)
- edit_existing_files / read_existing_files: ONLY paths that exist in VERIFIED PROJECT FILE MAP
- create_new_files: paths that do NOT exist yet but you will create (meaningful names under src/)
- filesLikelyChanged: mirror the same paths; set newFile: true for each create_new_files entry
- Component names (Counter, Todo) are NOT paths unless listed in the map or create_new_files
- Use RETRIEVAL GROUNDING hits for where relevant feature logic actually lives (e.g. src/App.tsx)
- Do NOT invent paths (no hallucinated folders, no Button0.tsx numbered placeholders)
- Do NOT use src/app/(app)/index.tsx unless that exact path is indexed
- For homepage/main screen edits, prefer HOMEPAGE CANDIDATES when listed
- risk: low = isolated UI/copy, medium = logic/state, high = auth/data/core flows
- steps must be actionable and ordered
- approvalQuestion should ask user to approve before any edits${retry}${jsonNote}${groqRules}`
}

async function requestPlanCompletion(
  settings: AppSettings,
  systemContext: string,
  userContent: string,
  planOpts: StreamOptions,
  isGroq: boolean
): Promise<string> {
  const planningRules = isGroq
    ? `${GROQ_PLAN_SYSTEM_JSON_RULES}

You are BryantLabs Agent in PLANNING mode.`
    : `You are BryantLabs Agent in PLANNING mode. Output JSON only.`

  return completeChatForAgent(
    settings,
    [
      {
        role: 'system',
        content: `${systemContext}

${planningRules}
Every file path must exist in the indexed repository path list provided by the user.`,
      },
      { role: 'user', content: userContent },
    ],
    {
      ...planOpts,
      cloudTask: userContent.slice(0, 500),
      requestKind: planOpts.requestKind,
    }
  )
}

/**
 * Parse planner response with retries:
 * 1) extract → 2) strict LLM retry → 3) repair extraction → fail + diagnostics
 */
async function parsePlanFromModelWithRetries(
  settings: AppSettings,
  systemContext: string,
  buildUserPrompt: (jsonStrictNote?: string) => string,
  planOpts: StreamOptions,
  providerId: AIProviderId,
  task: string,
  onDiagnostics: (d: PlannerParseDiagnosticsState) => void
): Promise<AgentPlan> {
  const isGroq = providerId === 'groq'
  const strictReminder = isGroq ? GROQ_PLAN_JSON_STRICT_REMINDER : PLAN_JSON_STRICT_REMINDER

  let raw = await requestPlanCompletion(
    settings,
    systemContext,
    buildUserPrompt(),
    planOpts,
    isGroq
  )
  let attempt = parsePlanResponse(raw, providerId)
  if (attempt.plan) return attempt.plan

  raw = await requestPlanCompletion(
    settings,
    systemContext,
    buildUserPrompt(strictReminder),
    planOpts,
    isGroq
  )
  attempt = parsePlanResponse(raw, providerId)
  if (attempt.plan) return attempt.plan

  attempt = parsePlanResponse(raw, providerId, true)
  if (attempt.plan) return attempt.plan

  const diagnostics: PlannerParseDiagnosticsState = {
    phase: 'plan',
    parseAttempts: 3,
    schemaErrors: attempt.schema.errors,
    extractErrors: attempt.extractErrors,
    extractNotes: attempt.extractNotes,
    schemaWarnings: attempt.schema.warnings,
    rawResponse: isGroq
      ? sanitizePlannerRawPreview(raw)
      : truncatePlannerRaw(raw),
    repaired: attempt.repaired,
    ...(isGroq
      ? {
          provider: 'groq' as const,
          headline: GROQ_PLAN_PARSE_FAILURE_HEADLINE,
        }
      : {}),
  }
  onDiagnostics({
    ...diagnostics,
    extractNotes: [
      ...diagnostics.extractNotes,
      'Using fallback plan after JSON parse failure',
    ],
  })

  if (import.meta.env.DEV) {
    console.debug('[planner] fallback plan', {
      schemaErrors: attempt.schema.errors,
      extractErrors: attempt.extractErrors,
    })
  }

  return buildFallbackPlanFromTask(task)
}

export async function generateAgentPlan(
  settings: AppSettings,
  project: ProjectProfile,
  task: string,
  isErrorFix = false,
  errorFixTarget?: ErrorFixTarget,
  prebuiltFileMap?: Awaited<ReturnType<typeof buildProjectFileMap>>,
  hooks?: {
    errorFixTargets?: ErrorFixTarget[]
    onPlannerParseDiagnostics?: (d: PlannerParseDiagnosticsState) => void
    clearPlannerParseDiagnostics?: () => void
    onPlanDiscoveryDiagnostics?: (d: PlanDiscoveryDiagnostics) => void
    onPlanningLog?: (line: string) => void
    onDeterministicFallback?: (plan: GreenfieldAppPlan) => void
    scaffoldMode?: boolean
    reuseGreenfieldPlan?: GreenfieldAppPlan
  }
): Promise<AgentPlan> {
  const errorFixTargets = hooks?.errorFixTargets
  if (!isSubstantiveUserPrompt(task)) {
    logPlannerSkipped('empty', task)
    throw new Error('Enter a task description before planning.')
  }

  logPlannerInvoked(task, 'generateAgentPlan')

  const micro = detectMicroEditTask(task)
  const scaffoldMode = hooks?.scaffoldMode ?? false
  const planOptsPreview = buildPlanStreamOptions(settings, task, scaffoldMode)
  const planProviderPreview = resolveProviderForRequest(settings, planOptsPreview)
  const useCloudSaver =
    planProviderPreview.resolution.providerId !== 'ollama' &&
    isCloudTokenSaverEnabled(settings)

  if (!isErrorFix && micro.isMicroEdit && useCloudSaver) {
    const paths =
      micro.targetFiles.length > 0
        ? micro.targetFiles
        : errorFixTarget?.filePath
          ? [errorFixTarget.filePath]
          : []
    if (paths.length) {
      return buildMicroEditPlan(task, paths)
    }
  }

  const planOpts = buildPlanStreamOptions(settings, task, scaffoldMode)
  const planProviderId = resolvePlanProviderId(settings, planOpts)

  try {
    return await runTimedStage({
      stage: 'generateAgentPlan',
      timeoutMs: resolvePlanningChatTimeoutMs(),
      timerStartedLog: LOG_PLANNING_TIMEOUT_TIMER_STARTED,
      timeoutLog: LOG_PLANNING_TIMEOUT,
      timeoutCode: 'planning_timeout',
      onLog: hooks?.onPlanningLog,
      run: async () =>
        generateAgentPlanTimedBody({
          settings,
          project,
          task,
          isErrorFix,
          errorFixTarget,
          errorFixTargets,
          prebuiltFileMap,
          hooks,
          scaffoldMode,
          planOpts,
          planProviderId,
          isGroq: planProviderId === 'groq',
          useCloudSaver,
        }),
    })
  } catch (e) {
    if (
      e instanceof AgentStageTimeoutError &&
      e.code === 'planning_timeout' &&
      e.stage === 'generateAgentPlan' &&
      !isErrorFix
    ) {
      const catalog = await loadIndexedPathCatalog(project.id)
      const fileMap =
        prebuiltFileMap ?? (await buildProjectFileMap(project.id, catalog))
      const { plan, greenfieldPlan } = buildDeterministicGreenfieldAgentPlan(
        task,
        fileMap,
        {
          onLog: hooks?.onPlanningLog,
          reuseGreenfieldPlan: hooks?.reuseGreenfieldPlan,
          scaffoldMode,
          planningStage: e.stage,
        }
      )
      hooks?.onDeterministicFallback?.(greenfieldPlan)
      return plan
    }
    throw e
  }
}

async function generateAgentPlanTimedBody(opts: {
  settings: AppSettings
  project: ProjectProfile
  task: string
  isErrorFix: boolean
  errorFixTarget?: ErrorFixTarget
  errorFixTargets?: ErrorFixTarget[]
  prebuiltFileMap?: Awaited<ReturnType<typeof buildProjectFileMap>>
  hooks?: {
    onPlannerParseDiagnostics?: (d: PlannerParseDiagnosticsState) => void
    clearPlannerParseDiagnostics?: () => void
    onPlanDiscoveryDiagnostics?: (d: PlanDiscoveryDiagnostics) => void
    onPlanningLog?: (line: string) => void
    onDeterministicFallback?: (plan: GreenfieldAppPlan) => void
    scaffoldMode?: boolean
    reuseGreenfieldPlan?: GreenfieldAppPlan
  }
  scaffoldMode: boolean
  planOpts: StreamOptions
  planProviderId: AIProviderId
  isGroq: boolean
  useCloudSaver: boolean
}): Promise<AgentPlan> {
  const {
    settings,
    project,
    task,
    isErrorFix,
    errorFixTarget,
    errorFixTargets,
    prebuiltFileMap,
    hooks,
    scaffoldMode,
    planOpts,
    planProviderId,
    isGroq,
    useCloudSaver,
  } = opts

  const catalog = await loadIndexedPathCatalog(project.id)
  const fileMap = prebuiltFileMap ?? (await buildProjectFileMap(project.id, catalog))
  const stack = detectWorkspaceStack(fileMap)
  const hasViteScaffoldOnDisk =
    stack.hasViteConfig || stack.hasAppEntry || stack.hasPackageJson
  const effectiveScaffoldMode =
    scaffoldMode ||
    (isGreenfieldCreatePrompt(task) && hasViteScaffoldOnDisk)

  const greenfieldCreate =
    effectiveScaffoldMode ||
    shouldEnableScaffoldMode(task) ||
    isGreenfieldCreatePrompt(task)
  if (
    catalog.entries.length === 0 &&
    fileMap.existingPaths.size === 0 &&
    !greenfieldCreate
  ) {
    throw new Error(
      'No indexed source files for this project. Settings → Select folder → Scan project (or Rescan index).'
    )
  }

  let planDiscovery = recordDiscoveredFiles(createEmptyPlanDiscoveryDiagnostics(), fileMap)
  hooks?.onPlanDiscoveryDiagnostics?.(planDiscovery)

  const planningMode = inferPlanningMode(task, undefined, {
    scaffoldMode: effectiveScaffoldMode,
  })
  const planningModeNote = buildPlanningModePromptNote(planningMode)
  const blueprint = effectiveScaffoldMode
    ? buildGenericProductBlueprint(task, { existingPaths: fileMap.existingPaths })
    : null
  const fileMapBlock = buildProjectFileMapPromptBlock(fileMap)

  const indexedBlock = buildIndexedPathsPromptBlock(catalog, task)
  const retrievalBlock = await buildPlanRetrievalGroundingBlock(project.id, task, catalog)
  const userScoped = parseUserAllowedPathsFromTask(task)
  const userResolved = userScoped ? resolveUserScopedPaths(userScoped, catalog) : null
  const userScopeNote = userResolved?.length
    ? buildUserFileScopePromptNote(userResolved)
    : undefined

  const microForContext = detectMicroEditTask(task)
  const systemContext = await buildAssistantSystemPrompt({
    project,
    userQuery: task,
    mode: 'ask-repo',
    includeRepo: true,
    repoTraceMode: 'related',
    cloudTokenSaver: useCloudSaver,
    maxRepoFiles: microForContext.isMicroEdit ? 1 : 3,
    priorityPaths: microForContext.targetFiles.length
      ? microForContext.targetFiles
      : undefined,
    skipRanker: microForContext.isMicroEdit,
    fixedContextTier: AGENT_CONTEXT_TIER,
  })

  let lastRejected: { path: string; reason: string }[] = []

  async function throwGroundingFailure(
    message: string,
    rejected: { path: string; reason: string }[]
  ): Promise<never> {
    const suggestions = await rankRetrievalHits(project.id, task, { maxHits: 6 })
    throw new PlanPathGroundingError(
      `${message}\n\n${buildPlanGroundingFailureMessage(task, rejected, suggestions)}`,
      rejected,
      catalog.entries.slice(0, 30).map((e) => e.path),
      suggestions.map((s) => ({ path: s.path, snippet: s.snippet }))
    )
  }

  const onDiagnostics = (d: PlannerParseDiagnosticsState) => {
    hooks?.onPlannerParseDiagnostics?.(d)
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    const retryNote =
      attempt > 1 && lastRejected.length
        ? `${formatPlanValidationRetryNote(
            {
              valid: false,
              needsReplan: lastRejected.some((r) =>
                r.reason.includes('not classified')
              ),
              blocked: lastRejected.map((r) => ({
                path: r.path,
                reason: r.reason,
              })),
              unclassified: lastRejected
                .filter((r) => r.reason.includes('not classified'))
                .map((r) => ({ path: r.path, reason: r.reason })),
              readExisting: [],
              editExisting: [],
              createNew: [],
              scheduledCreations: new Set(),
            },
            fileMap
          )}`
        : undefined

    const draft = await parsePlanFromModelWithRetries(
      settings,
      systemContext,
      (jsonStrictNote) =>
        buildPlanPrompt(
          task,
          isErrorFix,
          indexedBlock,
          fileMapBlock,
          planningModeNote,
          retrievalBlock,
          retryNote,
          errorFixTarget,
          errorFixTargets,
          userScopeNote,
          jsonStrictNote,
          isGroq
        ),
      planOpts,
      planProviderId,
      task,
      onDiagnostics
    )

    hooks?.clearPlannerParseDiagnostics?.()

    let { plan, rejected, hasNotFound, remapped } = await groundAgentPlanAsync(
      draft,
      catalog,
      project.id,
      task
    )

    if (remapped.length) {
      lastRejected = []
      hasNotFound = false
    }

    if (hasNotFound) {
      if (attempt < 3) {
        lastRejected = rejected
        continue
      }
      await throwGroundingFailure(
        `Plan references paths not in repo index: ${rejected.map((r) => r.path).join(', ')}`,
        rejected
      )
    }

    plan = normalizePlanWithClassification(plan)
    const fileValidation = validatePlannerFileReferences(
      plan,
      fileMap,
      catalog,
      task
    )
    planDiscovery = {
      ...planDiscovery,
      ...buildPlanClassificationDiagnostics(fileMap, fileValidation),
    }
    hooks?.onPlanDiscoveryDiagnostics?.(planDiscovery)

    if (fileValidation.needsReplan && attempt < 3) {
      lastRejected = fileValidation.unclassified.map((u) => ({
        path: u.path,
        reason: u.reason,
      }))
      continue
    }

    if (!fileValidation.valid) {
      if (attempt < 3 && fileValidation.blocked.length > 0) {
        lastRejected = fileValidation.blocked.map((b) => ({
          path: b.path,
          reason: b.reason,
        }))
        continue
      }
      const failed = [
        ...fileValidation.blocked,
        ...fileValidation.unclassified.map((u) => ({
          path: u.path,
          reason: u.reason,
        })),
      ]
      await throwGroundingFailure(
        `Plan file classification failed: ${failed.map((f) => f.path).join(', ')}`,
        failed
      )
    }

    const pathErrors = validatePlanPaths(plan, catalog, task)
    if (pathErrors.length > 0) {
      if (attempt < 3) {
        lastRejected = pathErrors.map((e) => ({ path: e, reason: 'validation failed' }))
        continue
      }
      await throwGroundingFailure('Plan path validation failed after retries.', lastRejected)
    }

    if (errorFixTargets && errorFixTargets.length > 1 && plan.filesLikelyChanged.length > 0) {
      plan = constrainPlanToErrorFixTargets(plan, errorFixTargets, catalog)
    } else if (errorFixTarget && plan.filesLikelyChanged.length > 0) {
      plan = constrainPlanToErrorFixTarget(plan, errorFixTarget, catalog)
    }

    if (userResolved?.length) {
      plan = constrainPlanToUserPaths(plan, userResolved)
    }

    if (plan.filesLikelyChanged.length === 0 && rejected.length > 0) {
      await throwGroundingFailure(
        'No valid files in plan after grounding to indexed paths.',
        rejected
      )
    }

    let finalPlan = normalizePlanWithClassification(plan)
    if (blueprint) {
      finalPlan = mergeBlueprintIntoPlan(finalPlan, blueprint)
    }
    return finalPlan
  }

  return await throwGroundingFailure(
    'Could not produce a plan using only indexed file paths after 3 attempts.',
    lastRejected
  )
}
