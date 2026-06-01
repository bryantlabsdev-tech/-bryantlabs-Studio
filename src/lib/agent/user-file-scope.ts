import type { AgentPlan } from '@/types/agent'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import { resolveIndexedPath } from '@/lib/agent/paths'

const PATH_IN_TEXT =
  /(?:^|[\s,("'`])([\w./-]+\.(?:tsx?|jsx?|css|scss|html?|json|md|vue|svelte))(?:\s|$|[,)"'`])/gi

const ONLY_EDIT =
  /\bonly\s+(?:edit|modify|change|update|touch)\s+([^.!?\n]+)/i

const FIX_ONLY = /\bfix\s+only\s+([^.!?\n]+)/i

const DO_NOT_TOUCH =
  /\b(?:do\s+not|don't|never)\s+(?:touch|regenerate|modify|change|update)\s+([^.!?\n]+)/gi

function collectPathsFromSegment(segment: string): string[] {
  const found = new Set<string>()
  let pm: RegExpExecArray | null
  const re = new RegExp(PATH_IN_TEXT.source, 'gi')
  while ((pm = re.exec(segment)) !== null) {
    const p = pm[1].replace(/\\/g, '/').replace(/^\.\//, '')
    if (p.includes('/')) found.add(p)
  }

  if (found.size === 0) {
    const parts = segment.split(/\s+and\s+|,\s*/i)
    for (const part of parts) {
      const t = part.trim().replace(/^[`'"]|[`'"]$/g, '')
      if (/\.(tsx?|jsx?|css)$/i.test(t)) {
        found.add(t.replace(/\\/g, '/').replace(/^\.\//, ''))
      }
    }
  }

  return [...found]
}

/** Parse explicit "only edit …" / "fix only …" paths from the user task. */
export function parseUserAllowedPathsFromTask(task: string): string[] | null {
  const m = task.match(ONLY_EDIT) ?? task.match(FIX_ONLY)
  if (!m?.[1]) return null
  const paths = collectPathsFromSegment(m[1])
  return paths.length > 0 ? paths : null
}

/** Paths the user asked not to regenerate or touch. */
export function parseUserExcludedPathsFromTask(task: string): string[] {
  const found = new Set<string>()
  let m: RegExpExecArray | null
  const re = new RegExp(DO_NOT_TOUCH.source, 'gi')
  while ((m = re.exec(task)) !== null) {
    for (const p of collectPathsFromSegment(m[1])) found.add(p)
  }
  if (/\bdo\s+not\s+regenerate\s+any\s+other\s+files\b/i.test(task)) {
    const allowed = parseUserAllowedPathsFromTask(task)
    if (allowed?.length === 1) {
      // Caller may filter blueprint paths against disk; flag is semantic only here.
    }
  }
  return [...found]
}

export function filterPathsByUserExclusions(
  paths: string[],
  excluded: string[]
): string[] {
  if (!excluded.length) return paths
  const ex = new Set(excluded.map((p) => p.replace(/\\/g, '/')))
  return paths.filter((p) => !ex.has(p.replace(/\\/g, '/')))
}

export function resolveUserScopedPaths(
  userPaths: string[],
  catalog: IndexedPathCatalog
): string[] {
  const resolved: string[] = []
  for (const raw of userPaths) {
    const r = resolveIndexedPath(raw, catalog)
    const p = r.resolvedPath ?? raw.replace(/\\/g, '/')
    if (catalog.pathSet.has(p)) resolved.push(p)
  }
  return [...new Set(resolved)]
}

export function constrainPlanToUserPaths(plan: AgentPlan, paths: string[]): AgentPlan {
  const list = paths.map((path) => ({
    path,
    reason: 'User restricted edits to this file only',
    risk: 'low' as const,
  }))
  return {
    ...plan,
    summary: plan.summary || `Edit only: ${paths.join(', ')}`,
    filesLikelyChanged: list,
    steps: plan.steps.map((s, i) => ({
      ...s,
      order: i + 1,
      files: paths,
      description: s.description || `Change ${paths.join(', ')} per user request`,
    })),
  }
}

export function buildUserFileScopePromptNote(paths: string[]): string {
  return `
CRITICAL — USER FILE SCOPE:
- Edit ONLY these files: ${paths.join(', ')}
- Do NOT edit package.json, vite.config.ts, index.html, main.tsx, or any other file
- filesLikelyChanged and steps[].files MUST list only the paths above`
}

export function filterPatchesToUserPaths<T extends { path: string }>(
  patches: T[],
  allowed: string[],
  allowMismatch: () => boolean
): { patches: T[]; blocked: string[] } {
  const allowedSet = new Set(allowed.map((p) => p.replace(/\\/g, '/')))
  const matching = patches.filter((p) => allowedSet.has(p.path.replace(/\\/g, '/')))
  const blocked = patches
    .filter((p) => !allowedSet.has(p.path.replace(/\\/g, '/')))
    .map((p) => p.path)

  if (blocked.length === 0 || allowMismatch()) {
    return { patches: blocked.length && allowMismatch() ? patches : matching, blocked }
  }
  return { patches: matching, blocked }
}
