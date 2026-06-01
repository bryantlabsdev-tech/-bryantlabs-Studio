import type { AgentPlan, AgentPlanFile } from '@/types/agent'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import {
  buildGenericProductBlueprint,
  mergeBlueprintIntoPlan,
} from '@/lib/agent/generic-product-blueprint'
import { normalizePlanWithClassification } from '@/lib/agent/plan-classification'
import {
  isGreenfieldCreatePrompt,
  shouldEnableScaffoldMode,
} from '@/lib/agent/greenfield-detection'
import {
  formatGreenfieldPlanLog,
  planGreenfieldAppHeuristic,
  type GreenfieldAppPlan,
} from '@/lib/agent/greenfield-planner'
import { detectWorkspaceStack } from '@/lib/agent/workspace-stack'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { LOG_PLANNING_TIMEOUT } from '@/lib/agent/agent-stage-timeout'

export const LOG_LLM_PLANNER_SKIPPED = 'llmPlannerUsed=false'
export const LOG_DETERMINISTIC_GREENFIELD_FALLBACK = 'fallback=deterministic_greenfield_plan'
export const LOG_PLAN_READY = 'planReady=true'
export const LOG_GENERATION_STARTED = 'generationStarted=true'

export function emitDeterministicGreenfieldPlanningLogs(
  onLog: (line: string) => void,
  stage = 'generateAgentPlan'
): void {
  onLog(`${LOG_PLANNING_TIMEOUT} stage=${stage}`)
  onLog(`${LOG_LLM_PLANNER_SKIPPED} ${LOG_DETERMINISTIC_GREENFIELD_FALLBACK}`)
}

export interface DeterministicGreenfieldAgentPlanResult {
  plan: AgentPlan
  greenfieldPlan: GreenfieldAppPlan
}

/**
 * Build an AgentPlan from the dynamic heuristic greenfield planner when LLM planning times out.
 * Reuses an existing GreenfieldAppPlan when available (e.g. post-scaffold handoff).
 */
export function buildDeterministicGreenfieldAgentPlan(
  objective: string,
  fileMap: Pick<ProjectFileMap, 'existingPaths'>,
  opts?: {
    onLog?: (line: string) => void
    reuseGreenfieldPlan?: GreenfieldAppPlan
    scaffoldMode?: boolean
    planningStage?: string
  }
): DeterministicGreenfieldAgentPlanResult {
  const log = opts?.onLog ?? (() => {})
  emitDeterministicGreenfieldPlanningLogs(log, opts?.planningStage ?? 'generateAgentPlan')

  const greenfieldPlan =
    opts?.reuseGreenfieldPlan ??
    planGreenfieldAppHeuristic(objective, {
      existingPaths: fileMap.existingPaths,
      onLog: log,
    })

  if (!opts?.reuseGreenfieldPlan) {
    log(formatGreenfieldPlanLog(greenfieldPlan))
  }

  const stack = detectWorkspaceStack(fileMap)
  const createNewFlow =
    opts?.scaffoldMode === true ||
    shouldEnableScaffoldMode(objective) ||
    isGreenfieldCreatePrompt(objective) ||
    stack.hasViteConfig ||
    stack.hasAppEntry

  const paths = greenfieldPlan.files
    .map((p) => normalizeRepoPath(p))
    .filter((p): p is string => !!p)

  const createNewFiles = paths.filter((p) => !fileMap.existingPaths.has(p))
  const editExistingFiles = paths.filter((p) => fileMap.existingPaths.has(p))

  const filesLikelyChanged: AgentPlanFile[] = paths.map((path) => ({
    path,
    reason: createNewFlow
      ? fileMap.existingPaths.has(path)
        ? 'Scaffolded entry — edit in place'
        : 'Dynamic greenfield module'
      : 'Deterministic greenfield plan',
    risk: 'medium' as const,
    newFile: !fileMap.existingPaths.has(path),
  }))

  const base: AgentPlan = {
    summary: `Build ${greenfieldPlan.displayName}: ${greenfieldPlan.purpose.slice(0, 220)}`,
    steps: [
      {
        order: 1,
        title: 'Implement app UI and modules',
        description: objective.trim().slice(0, 800),
        files: paths,
      },
      {
        order: 2,
        title: 'Verify build and preview',
        description:
          'Run npx tsc --noEmit, npm run build, start preview, fix errors before finishing.',
        files: paths,
      },
    ],
    filesLikelyChanged,
    risks: ['Deterministic greenfield plan (LLM planning timed out)'],
    approvalQuestion: 'Approve to generate and apply the app?',
    fileClassification: {
      readExistingFiles: [],
      editExistingFiles: editExistingFiles,
      createNewFiles: createNewFiles,
    },
  }

  const blueprint = buildGenericProductBlueprint(objective, {
    existingPaths: fileMap.existingPaths,
  })

  const plan = normalizePlanWithClassification(
    mergeBlueprintIntoPlan(base, blueprint)
  )
  log(LOG_PLAN_READY)

  return { plan, greenfieldPlan }
}
