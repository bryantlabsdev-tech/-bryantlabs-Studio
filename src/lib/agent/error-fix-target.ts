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
