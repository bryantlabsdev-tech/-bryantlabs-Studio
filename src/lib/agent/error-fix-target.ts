import type { AgentPatch, AgentPlan } from '@/types/agent'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import { resolveIndexedPath } from '@/lib/agent/paths'
import { filterEditablePaths } from '@/lib/agent/safety'

export interface ErrorFixTarget {
  filePath: string
  line?: number
}

export function constrainPlanToErrorFixTarget(
  plan: AgentPlan,
  target: ErrorFixTarget,
  catalog: IndexedPathCatalog
): AgentPlan {
  const resolved = resolveIndexedPath(target.filePath, catalog)
  const path = resolved.resolvedPath ?? target.filePath.replace(/\\/g, '/')

  return {
    ...plan,
    summary: `Fix error in ${path}`,
    filesLikelyChanged: [
      {
        path,
        reason: 'Diagnostic reported an error in this file — edit only this file',
        risk: 'low',
      },
    ],
    steps: plan.steps.map((s, i) => ({
      ...s,
      order: i + 1,
      files: [path],
      description: s.description || `Fix the reported error in ${path}`,
    })),
  }
}

export function getErrorFixAllowedPaths(
  target: ErrorFixTarget,
  catalog: IndexedPathCatalog
): string[] {
  const resolved = resolveIndexedPath(target.filePath, catalog)
  const path = resolved.resolvedPath
  if (!path || !catalog.pathSet.has(path)) return []
  return filterEditablePaths([path])
}

export function filterPatchesToErrorFixTarget(
  patches: AgentPatch[],
  targetFile: string,
  allowMismatch: () => boolean
): { patches: AgentPatch[]; blocked: string[]; allowedMismatch: boolean } {
  const norm = targetFile.replace(/\\/g, '/')
  const matching = patches.filter((p) => p.path.replace(/\\/g, '/') === norm)
  const blocked = patches
    .filter((p) => p.path.replace(/\\/g, '/') !== norm)
    .map((p) => p.path)

  if (blocked.length === 0) {
    return { patches: matching, blocked: [], allowedMismatch: false }
  }

  if (allowMismatch()) {
    return { patches, blocked, allowedMismatch: true }
  }

  return { patches: matching, blocked, allowedMismatch: false }
}

export function buildErrorFixPlanPromptNote(target: ErrorFixTarget): string {
  return `
CRITICAL — ERROR FIX TARGET:
- Edit ONLY this file: ${target.filePath}
- filesLikelyChanged MUST list only: ${target.filePath}
- steps[].files MUST only include: ${target.filePath}
- Do NOT edit other files (e.g. do not change App.tsx if the error is in main.tsx)
- The error message points at ${target.filePath}; fix the import/syntax there.`
}

export function buildErrorFixBatchPlanPromptNote(targets: ErrorFixTarget[]): string {
  const files = targets.map((t) => t.filePath)
  return `
CRITICAL — MULTI-FILE REPAIR BATCH:
- Root-cause cluster spans these files — repair ALL together in one plan
- filesLikelyChanged MUST include: ${files.join(', ')}
- steps[].files MUST only use paths from that list
- Fix imports/exports/types across the cluster; do not rewrite unrelated files
- Primary error file: ${targets[0]?.filePath ?? files[0]}`
}

export function constrainPlanToErrorFixTargets(
  plan: AgentPlan,
  targets: ErrorFixTarget[],
  catalog: IndexedPathCatalog
): AgentPlan {
  const paths = getErrorFixAllowedPathsFromTargets(targets, catalog)
  if (paths.length === 0) {
    return constrainPlanToErrorFixTarget(plan, targets[0]!, catalog)
  }
  const filesLikelyChanged = paths.map((path) => ({
    path,
    reason: 'Part of a multi-file repair batch for related build errors',
    risk: 'medium' as const,
  }))
  return {
    ...plan,
    summary: `Multi-file repair: ${paths.join(', ')}`,
    filesLikelyChanged,
    steps: [
      {
        order: 1,
        title: 'Repair related files',
        description: `Fix build errors together in: ${paths.join(', ')}`,
        files: paths,
      },
      ...plan.steps.slice(1).map((s, i) => ({ ...s, order: i + 2 })),
    ],
  }
}

export function getErrorFixAllowedPathsFromTargets(
  targets: ErrorFixTarget[],
  catalog: IndexedPathCatalog
): string[] {
  const out: string[] = []
  for (const t of targets) {
    out.push(...getErrorFixAllowedPaths(t, catalog))
  }
  return [...new Set(out)]
}

export function filterPatchesToErrorFixTargets(
  patches: AgentPatch[],
  allowedPaths: string[],
  allowMismatch: () => boolean
): { patches: AgentPatch[]; blocked: string[]; allowedMismatch: boolean } {
  const allowed = new Set(allowedPaths.map((p) => p.replace(/\\/g, '/')))
  const matching = patches.filter((p) => allowed.has(p.path.replace(/\\/g, '/')))
  const blocked = patches
    .filter((p) => !allowed.has(p.path.replace(/\\/g, '/')))
    .map((p) => p.path)

  if (blocked.length === 0) {
    return { patches: matching, blocked: [], allowedMismatch: false }
  }
  if (allowMismatch()) {
    return { patches, blocked, allowedMismatch: true }
  }
  return { patches: matching, blocked, allowedMismatch: false }
}
