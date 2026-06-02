import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import { sortBroadUiGenerationOrder } from '@/lib/agent/broad-ui-path-order'
import type { GreenfieldAppPlan } from '@/lib/agent/greenfield-planner'
import {
  detectSaaSScale,
  planSaaSScaleGeneration,
} from '@/lib/agent/saas-scale-blueprint'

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
  // SaaS-scale prompts (CRM, dashboards, admin panels, multi-route SaaS) expand
  // into a feature/route-organized file plan generated in dependency order.
  const saasPaths = resolveSaaSScalePaths(opts.objective)
  return mergeGreenfieldGenerationPaths(fromPlan, opts.productBlueprintPaths, saasPaths)
}

/**
 * When a prompt is SaaS-scale, return the chunk-ordered (foundation-first) file
 * plan so generation/assembly proceeds dependency-first. Returns [] otherwise.
 */
export function resolveSaaSScalePaths(objective?: string): string[] {
  if (!objective || !detectSaaSScale(objective)) return []
  const plan = planSaaSScaleGeneration(objective)
  if (!plan.useChunkedGeneration) return []
  // Preserve dependency order: emit chunk files in chunk order (foundation,
  // shared, then features/routes), de-duplicated.
  const ordered: string[] = []
  const seen = new Set<string>()
  for (const chunk of plan.chunkPlan.chunks) {
    for (const f of chunk.files) {
      if (!seen.has(f)) {
        seen.add(f)
        ordered.push(f)
      }
    }
  }
  return ordered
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
