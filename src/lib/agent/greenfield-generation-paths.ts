import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import { sortBroadUiGenerationOrder } from '@/lib/agent/broad-ui-path-order'
import type { GreenfieldAppPlan } from '@/lib/agent/greenfield-planner'

/**
 * When the heuristic recommends several files, the LLM planner often returns only
 * App.tsx + index.css. Do not let that minimal list drive generation.
 */
export const LLM_MINIMAL_FILE_COLLAPSE_THRESHOLD = 4

export function getHeuristicBlueprintPaths(
  plan: GreenfieldAppPlan | undefined,
  objective?: string
): string[] {
  if (!plan) return []
  const planned = plan.files ?? []
  let heuristic = plan.blueprint?.allPaths ?? []
  const recommended = plan.blueprint?.recommendedFileCount ?? heuristic.length

  if (
    objective &&
    recommended >= LLM_MINIMAL_FILE_COLLAPSE_THRESHOLD &&
    planned.length < recommended &&
    heuristic.length < recommended
  ) {
    heuristic = inferDynamicAppBlueprint(objective).allPaths
  }

  if (!heuristic.length) return planned
  if (planned.length >= heuristic.length) return planned
  if (
    recommended >= LLM_MINIMAL_FILE_COLLAPSE_THRESHOLD &&
    heuristic.length > planned.length
  ) {
    return heuristic
  }
  return planned.length ? planned : heuristic
}

export function mergeGreenfieldGenerationPaths(
  ...pathLists: (string[] | undefined)[]
): string[] {
  const merged = new Set<string>()
  for (const list of pathLists) {
    for (const p of list ?? []) {
      const trimmed = p?.trim()
      if (trimmed) merged.add(trimmed)
    }
  }
  return sortBroadUiGenerationOrder([...merged])
}

export function resolveGreenfieldGenerationFilePaths(opts: {
  greenfieldPlan?: GreenfieldAppPlan
  productBlueprintPaths?: string[]
  objective?: string
}): string[] {
  const fromPlan = getHeuristicBlueprintPaths(opts.greenfieldPlan, opts.objective)
  return mergeGreenfieldGenerationPaths(fromPlan, opts.productBlueprintPaths)
}

/** Expand plan.files when LLM merge collapsed below the heuristic blueprint. */
export function applyGreenfieldPlanFileExpansion(
  plan: GreenfieldAppPlan,
  objective: string,
  onLog?: (line: string) => void
): GreenfieldAppPlan {
  const expanded = resolveGreenfieldGenerationFilePaths({
    greenfieldPlan: plan,
    objective,
  })
  if (expanded.length <= plan.files.length) return plan
  onLog?.(
    `greenfieldPlanExpanded=true from=${plan.files.length} to=${expanded.length}`
  )
  return { ...plan, files: expanded }
}
