/**
 * Choose the smallest relevant file set for edits using the dependency graph
 * and error diagnostics (not only model guesses or App.tsx defaults).
 */

import type { RunProjectState, StructuredDiagnostic } from '@/types/agent-run'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import {
  buildProjectDependencyGraph,
  getDependents,
  getDependencies,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { effectiveRoutingObjective } from '@/lib/agent/run-routing-context'
import { rankRetrievalHits } from '@/lib/agent/retrieval-context'
import { roleScoreBoost } from '@/lib/agent/run-project-state-ops'
import type { AppSettings } from '@/types'

const STYLE_EXT = /\.(css|scss|sass|less)$/i

function isStylePath(path: string): boolean {
  return STYLE_EXT.test(path)
}

function isLeafComponent(path: string, graph: ProjectDependencyGraph): boolean {
  if (isMainAppEntryPath(path) || isStylePath(path)) return false
  const node = graph.nodes.get(path)
  if (!node) return false
  if (node.kind !== 'component' && node.kind !== 'route' && node.kind !== 'screen') {
    return false
  }
  const deps = getDependencies(graph, path).filter((d) => !isStylePath(d))
  return deps.length <= 2
}

/**
 * From build errors, pick files to repair — prefer the error file and its
 * dependency neighborhood, not App.tsx unless the error is there.
 */
export function resolveRepairTargetPaths(opts: {
  diagnostics: StructuredDiagnostic[]
  fileContents: Record<string, string>
  maxFiles?: number
}): string[] {
  const max = opts.maxFiles ?? 6
  const graph = buildProjectDependencyGraph(opts.fileContents)
  const errorFiles = new Set<string>()
  for (const d of opts.diagnostics) {
    if (d.severity === 'error' && d.file) errorFiles.add(d.file)
  }
  if (errorFiles.size === 0) return []

  const selected = new Set<string>()
  for (const file of errorFiles) {
    selected.add(file)
    for (const dep of getDependencies(graph, file)) {
      if (!isStylePath(dep)) selected.add(dep)
    }
    for (const dep of getDependents(graph, file)) {
      selected.add(dep)
    }
  }

  const withoutApp = [...selected].filter((p) => {
    if (!isMainAppEntryPath(p)) return true
    return errorFiles.has(p)
  })
  const ordered = withoutApp.length > 0 ? withoutApp : [...selected]

  return ordered.slice(0, max)
}

/**
 * For follow-up / enhancement edits, rank candidate paths via retrieval and
 * deprioritize App.tsx when a leaf component is a better match.
 */
export async function resolveFollowUpEditCandidates(opts: {
  projectId: string
  objective: string
  settings: AppSettings
  fileMap?: ProjectFileMap
  fileContents?: Record<string, string>
  projectState?: RunProjectState
  maxFiles?: number
}): Promise<string[]> {
  const max = opts.maxFiles ?? 8
  const routing = effectiveRoutingObjective(opts.objective)
  const hits = await rankRetrievalHits(opts.projectId, routing, {
    maxHits: max + 4,
  })
  const fromRetrieval = hits.map((h) => h.path)

  const known = opts.fileMap
    ? [...opts.fileMap.existingPaths]
    : Object.keys(opts.fileContents ?? {})
  const graph = buildProjectDependencyGraph(
    opts.fileContents ?? Object.fromEntries(known.map((p) => [p, '']))
  )

  const pool = new Set<string>([
    ...fromRetrieval,
    ...(opts.projectState?.changedFiles ?? []),
    ...known.filter((p) => {
      const role = opts.projectState?.fileRoles?.[p.replace(/\\/g, '/')]
      return role === 'component' || role === 'style'
    }),
  ])

  const scored: { path: string; score: number }[] = []
  for (const path of pool) {
    let score = fromRetrieval.indexOf(path)
    if (score < 0) score = 80
    const norm = path.replace(/\\/g, '/')
    if (opts.projectState?.changedFiles.includes(norm)) score -= 15
    if (isLeafComponent(path, graph)) score -= 25
    if (isStylePath(path) && /\b(css|style|theme|color|layout|button)\b/i.test(routing)) {
      score -= 35
    }
    score += roleScoreBoost(path, opts.projectState?.fileRoles?.[norm], routing)
    scored.push({ path, score })
  }
  scored.sort((a, b) => a.score - b.score)
  const ranked = scored.map((s) => s.path)
  const withoutApp = ranked.filter((p) => !isMainAppEntryPath(p))
  const result = (withoutApp.length > 0 ? withoutApp : ranked).slice(0, max)
  return result
}

/** Broad UI direct generation focus — avoid App.tsx when a better owner exists. */
export function pickBroadUiFocusPath(opts: {
  allowedEditFiles: string[]
  planPaths?: string[]
  editCandidates?: string[]
}): string {
  const pool = [
    ...new Set([
      ...(opts.editCandidates ?? []),
      ...(opts.planPaths ?? []),
      ...opts.allowedEditFiles,
    ]),
  ].filter(Boolean)
  if (!pool.length) return 'src/App.tsx'

  const nonApp = pool.filter((p) => !isMainAppEntryPath(p))
  const component = nonApp.find((p) => /\/components?\//i.test(p) && /\.(tsx|jsx)$/i.test(p))
  if (component) return component
  const hook = nonApp.find((p) => /\/hooks?\//i.test(p))
  if (hook) return hook
  const css = nonApp.find((p) => /\.(css|scss)$/i.test(p))
  if (css) return css
  const anyTsx = nonApp.find((p) => /\.(tsx|jsx)$/i.test(p))
  if (anyTsx) return anyTsx
  return pool.find((p) => isMainAppEntryPath(p)) ?? pool[0]!
}

export function buildEditTargetingPromptNote(paths: string[]): string {
  if (!paths.length) return ''
  return `
EDIT TARGETING (prefer these files — smallest relevant set):
${paths.map((p) => `- ${p}`).join('\n')}
- Do not rewrite src/App.tsx unless the change truly belongs at the app shell level.`
}
