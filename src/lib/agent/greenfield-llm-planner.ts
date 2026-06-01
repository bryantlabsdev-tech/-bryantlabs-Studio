import type { AppSettings } from '@/types'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import {
  AgentStageTimeoutError,
  LOG_PLANNING_TIMEOUT,
  LOG_PLANNING_TIMEOUT_TIMER_STARTED,
  resolvePlanningChatTimeoutMs,
  runTimedStage,
} from '@/lib/agent/agent-stage-timeout'
import {
  capBlueprintFiles,
  inferDynamicAppBlueprint,
  type BlueprintFileSpec,
  type BlueprintVerificationCheck,
  type DynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'
import {
  extractPromptFeatures,
  maxAllowedPlannedFiles,
  validatePlannerFileCount,
} from '@/lib/agent/dynamic-heuristic-planner'
import {
  formatPlannerDiagnosticsFromBlueprint,
  minimizeBlueprintSpecs,
} from '@/lib/agent/dynamic-app-blueprint'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  LOG_DETERMINISTIC_GREENFIELD_FALLBACK,
  LOG_LLM_PLANNER_SKIPPED,
} from '@/lib/agent/deterministic-greenfield-agent-plan'
import {
  planGreenfieldAppHeuristic,
  formatGreenfieldPlanLog,
  type GreenfieldAppPlan,
} from '@/lib/agent/greenfield-planner'
import { applyGreenfieldStreamOptions } from '@/lib/agent/greenfield-run-policy'
import {
  applyGreenfieldPlanFileExpansion,
  LLM_MINIMAL_FILE_COLLAPSE_THRESHOLD,
} from '@/lib/agent/greenfield-generation-paths'

interface LlmPlanJson {
  purpose?: string
  displayName?: string
  screens?: string[]
  files?: Array<{ path: string; label?: string; role?: string }>
  verificationChecks?: Array<{
    id: string
    label: string
    keywords: string[]
    required?: boolean
    kind?: string
  }>
  storage?: 'none' | 'localStorage'
}

function parseLlmPlanJson(raw: string): LlmPlanJson | null {
  const trimmed = stripMarkdownFences(raw).trim()
  try {
    return JSON.parse(trimmed) as LlmPlanJson
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as LlmPlanJson
    } catch {
      return null
    }
  }
}

function toBlueprintSpec(row: { path: string; label?: string; role?: string }): BlueprintFileSpec | null {
  const path = normalizeRepoPath(row.path.startsWith('src/') ? row.path : `src/${row.path}`)
  if (!path) return null
  const role =
    row.role === 'app' || row.role === 'styles' || row.role === 'component' || row.role === 'lib'
      ? row.role
      : path.endsWith('App.tsx')
        ? 'app'
        : path.endsWith('.css')
          ? 'styles'
          : path.includes('/lib/')
            ? 'lib'
            : 'component'
  return {
    path,
    role,
    label: row.label ?? path.split('/').pop() ?? 'module',
    exportName: role === 'component' ? row.label?.replace(/\s/g, '') : undefined,
  }
}

function mergeLlmIntoBlueprint(
  heuristic: DynamicAppBlueprint,
  llm: LlmPlanJson,
  objective: string
): DynamicAppBlueprint {
  const specs: BlueprintFileSpec[] = []
  for (const row of llm.files ?? []) {
    const spec = toBlueprintSpec(row)
    if (spec) specs.push(spec)
  }
  if (!specs.some((s) => s.path.endsWith('App.tsx'))) {
    specs.push({ path: 'src/App.tsx', role: 'app', label: 'App root' })
  }
  if (!specs.some((s) => s.path.endsWith('index.css'))) {
    specs.push({ path: 'src/index.css', role: 'styles', label: 'Global styles' })
  }
  const maxFiles = maxAllowedPlannedFiles(heuristic.recommendedFileCount)
  let capped = capBlueprintFiles(specs.length ? specs : heuristic.files, maxFiles)
  if (
    specs.length > 0 &&
    capped.length < heuristic.files.length &&
    heuristic.recommendedFileCount >= LLM_MINIMAL_FILE_COLLAPSE_THRESHOLD
  ) {
    capped = capBlueprintFiles(heuristic.files, maxFiles)
  }
  if (capped.length > maxFiles) {
    const minimized = minimizeBlueprintSpecs(
      capped,
      heuristic.recommendedFileCount,
      heuristic.fileJustifications
    )
    capped = minimized.specs
  }
  const checks: BlueprintVerificationCheck[] = (llm.verificationChecks ?? heuristic.verificationChecks)
    .slice(0, 12)
    .map((c) => ({
      id: c.id,
      label: c.label,
      keywords: c.keywords ?? [],
      required: c.required !== false,
      kind: (c.kind as BlueprintVerificationCheck['kind']) ?? 'text',
    }))

  return {
    ...heuristic,
    purpose: llm.purpose ?? heuristic.purpose,
    displayName: llm.displayName ?? heuristic.displayName,
    screens: llm.screens?.length ? llm.screens : heuristic.screens,
    files: capped,
    storage: llm.storage ?? heuristic.storage,
    verificationChecks: checks.length ? checks : heuristic.verificationChecks,
    allPaths: capped.map((f) => f.path),
    verificationKeywords: heuristic.verificationKeywords,
    planId: heuristic.planId,
    stackTemplate: heuristic.stackTemplate,
    features: heuristic.features,
    dataModelNotes: heuristic.dataModelNotes,
    styling: heuristic.styling,
    promptFeatureCount: heuristic.promptFeatureCount,
    estimatedComplexity: heuristic.estimatedComplexity,
    complexityScore: heuristic.complexityScore,
    recommendedFileCount: heuristic.recommendedFileCount,
    estimatedScreens: heuristic.estimatedScreens,
    estimatedFeatures: heuristic.estimatedFeatures,
    fileJustifications: capped.reduce(
      (acc, f) => {
        const n = normalizeRepoPath(f.path)
        if (n) {
          acc[n] = heuristic.fileJustifications[n] ?? 'feature_module'
        }
        return acc
      },
      {} as DynamicAppBlueprint['fileJustifications']
    ),
    plannerValidationPassed: validatePlannerFileCount(
      capped.length,
      heuristic.recommendedFileCount
    ).ok,
  }
}

function planFromBlueprint(blueprint: DynamicAppBlueprint, objective: string): GreenfieldAppPlan {
  const components = blueprint.files
    .filter((f) => f.role === 'component')
    .map((f) => f.path)
  const utilities = blueprint.files
    .filter((f) => f.role === 'lib' || f.role === 'types')
    .map((f) => f.path)

  return {
    purpose: blueprint.purpose,
    displayName: blueprint.displayName,
    screens: blueprint.screens,
    components,
    utilities,
    storage: blueprint.storage,
    apiNeeds: inferApiNeedsFromObjective(objective),
    files: blueprint.allPaths,
    verificationCheckIds: blueprint.verificationChecks.map((c) => c.id),
    blueprint,
  }
}

function inferApiNeedsFromObjective(objective: string): string[] {
  const needs: string[] = []
  const t = objective.toLowerCase()
  if (/\b(?:rest|api|graphql|fetch|axios)\b/.test(t)) needs.push('http_client')
  if (/\b(?:auth|login|signup|session)\b/.test(t)) needs.push('auth')
  if (/\b(?:database|postgres|firebase|supabase)\b/.test(t)) needs.push('backend_database')
  if (/\b(?:websocket|realtime|live)\b/.test(t)) needs.push('realtime')
  return needs
}

function heuristicFallback(
  objective: string,
  log: (line: string) => void,
  existingPaths?: Set<string>,
  reason?: string
): { plan: GreenfieldAppPlan; llmPlannerUsed: boolean } {
  const fallbackTag =
    reason === 'planning_timeout'
      ? LOG_DETERMINISTIC_GREENFIELD_FALLBACK
      : 'fallback=heuristic'
  if (reason) {
    log(`${LOG_LLM_PLANNER_SKIPPED} reason=${reason} ${fallbackTag}`)
  } else {
    log(`${LOG_LLM_PLANNER_SKIPPED} ${fallbackTag}`)
  }
  const plan = planGreenfieldAppHeuristic(objective, { existingPaths, onLog: log })
  return { plan, llmPlannerUsed: false }
}

/**
 * Single LLM planning attempt with tier timeout; on timeout/parse failure → dynamic heuristic only.
 */
export async function planGreenfieldAppWithLlm(
  objective: string,
  settings: AppSettings,
  opts?: { onLog?: (line: string) => void; existingPaths?: Set<string> }
): Promise<{ plan: GreenfieldAppPlan; llmPlannerUsed: boolean }> {
  const heuristic = inferDynamicAppBlueprint(objective, { existingPaths: opts?.existingPaths })
  const log = opts?.onLog ?? (() => {})
  const maxFiles = heuristic.recommendedFileCount
  const planningTimeoutMs = resolvePlanningChatTimeoutMs()

  const prompt = [
    'You are a software architect. Output ONLY JSON (no markdown).',
    'Shape:',
    '{"displayName":"...","purpose":"...","screens":["main"],"storage":"localStorage","files":[{"path":"src/App.tsx","role":"app","label":"..."}],"verificationChecks":[{"id":"...","label":"...","keywords":["..."],"required":true,"kind":"text"}]}',
    `Rules: include src/App.tsx and src/index.css. Plan up to ${maxFiles} files (complexity=${heuristic.complexityScore}). When the heuristic lists multiple paths, include every listed path — do not collapse to App.tsx only. Infer ONLY from the user task.`,
    `Task: ${objective.slice(0, 1200)}`,
    `Heuristic hint (${heuristic.estimatedComplexity}, ${heuristic.allPaths.length} files): ${heuristic.allPaths.join(', ')}`,
  ].join('\n')

  try {
    const raw = await runTimedStage({
      stage: 'planGreenfieldAppWithLlm',
      timeoutMs: planningTimeoutMs,
      timerStartedLog: LOG_PLANNING_TIMEOUT_TIMER_STARTED,
      timeoutLog: LOG_PLANNING_TIMEOUT,
      timeoutCode: 'planning_timeout',
      onLog: log,
      run: () =>
        completeChatForAgent(
          settings,
          [
            { role: 'system', content: 'Output valid JSON only.' },
            { role: 'user', content: prompt },
          ],
          applyGreenfieldStreamOptions(
            {
              mode: 'ask-repo',
              requestKind: 'plan',
              format: 'json',
              numPredict: 4096,
              skipPlanningStageTimeout: true,
            },
            { scaffoldMode: true, settings }
          )
        ),
    })

    const parsed = parseLlmPlanJson(raw)
    if (parsed?.files?.length) {
      const blueprint = mergeLlmIntoBlueprint(heuristic, parsed, objective)
      log(formatPlannerDiagnosticsFromBlueprint(blueprint))
      if (!blueprint.plannerValidationPassed) {
        return heuristicFallback(objective, log, opts?.existingPaths, 'planner_over_file_cap')
      }
      const plan = applyGreenfieldPlanFileExpansion(
        planFromBlueprint(blueprint, objective),
        objective,
        log
      )
      log('llmPlannerUsed=true')
      log(formatGreenfieldPlanLog(plan))
      return { plan, llmPlannerUsed: true }
    }
    return heuristicFallback(objective, log, opts?.existingPaths, 'parse_empty')
  } catch (e) {
    if (e instanceof AgentStageTimeoutError) {
      log(LOG_PLANNING_TIMEOUT)
      return heuristicFallback(objective, log, opts?.existingPaths, 'planning_timeout')
    }
    const msg = e instanceof Error ? e.message : String(e)
    return heuristicFallback(objective, log, opts?.existingPaths, msg.slice(0, 80))
  }
}
