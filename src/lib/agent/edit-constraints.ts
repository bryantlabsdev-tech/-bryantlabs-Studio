/**
 * Natural-language edit constraints → allowed/forbidden path sets.
 * Enforced at tool validation and patch apply time.
 */

import type { AgentPatch } from '@/types/agent'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import {
  buildProjectDependencyGraph,
  type GraphNodeKind,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'
import {
  parseUserAllowedPathsFromTask,
  parseUserExcludedPathsFromTask,
} from '@/lib/agent/user-file-scope'
import { extractScopedEditFiles } from '@/lib/agent/tool-loop/scope-files'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'

export type ConstraintKind =
  | 'ui_only'
  | 'css_only'
  | 'no_auth'
  | 'no_storage'
  | 'no_backend'
  | 'keep_supabase'
  | 'explicit_paths'

export interface EditConstraintPolicy {
  /** When set, edits must stay within this set (after resolution). */
  allowedPaths: string[] | null
  forbiddenPaths: string[]
  kinds: ConstraintKind[]
  uiOnly: boolean
  cssOnly: boolean
  summary: string
}

const UI_ONLY_RE =
  /\b(?:ui\s*only|only\s+(?:ui|styling|styles?|css|theme|layout|appearance|visual)|visual\s+only|style\s+only|cosmetic\s+only)\b/i

const CSS_ONLY_RE =
  /\b(?:only\s+(?:change\s+)?css|css\s+only|stylesheet\s+only|only\s+(?:edit\s+)?(?:the\s+)?styles?)\b/i

const NO_AUTH_RE =
  /\b(?:do\s+not\s+(?:touch|modify|change|edit)\s+(?:auth|authentication|login)|don't\s+touch\s+auth|leave\s+auth\s+alone|no\s+auth\s+changes?)\b/i

const NO_STORAGE_RE =
  /\b(?:do\s+not\s+(?:touch|modify|change)\s+(?:storage|localstorage|local\s+storage)|don't\s+touch\s+storage|local\s+storage\s+only)\b/i

const NO_BACKEND_RE =
  /\b(?:do\s+not\s+(?:touch|modify|change)\s+(?:backend|api|server)|don't\s+touch\s+(?:the\s+)?backend|no\s+backend)\b/i

const KEEP_SUPABASE_RE = /\b(?:keep\s+supabase|do\s+not\s+(?:touch|modify)\s+supabase)\b/i

const PATH_IN_TEXT_RE =
  /(?:^|[\s,(])([\w./-]+\.(?:tsx?|jsx?|css|scss|sass|less))(?=\s|$|[,)'"`])/gi

function extractPathsWithExtensions(text: string): string[] {
  const found = new Set<string>()
  let m: RegExpExecArray | null
  PATH_IN_TEXT_RE.lastIndex = 0
  while ((m = PATH_IN_TEXT_RE.exec(text)) !== null) {
    found.add(m[1].replace(/\\/g, '/').replace(/^\.\//, ''))
  }
  return [...found]
}

const KIND_PATH_PATTERNS: Record<
  Exclude<ConstraintKind, 'explicit_paths'>,
  (path: string, kind: GraphNodeKind) => boolean
> = {
  ui_only: (p) => /\.(css|scss|sass|less)$/i.test(p) || /\/(components?|ui)\//i.test(p),
  css_only: (p) => /\.(css|scss|sass|less)$/i.test(p),
  no_auth: (p, k) =>
    k === 'context' ||
    /\/(auth|authentication|login)\//i.test(p) ||
    /Auth(Context|Provider|Screen|Service)/i.test(p),
  no_storage: (p, k) =>
    k === 'lib' && /(storage|persist|localstorage)/i.test(p) ||
    /\/(storage|store)\//i.test(p) ||
    /storage\.(ts|tsx)$/i.test(p),
  no_backend: (p, k) =>
    k === 'service' ||
    /\/(api|services?|backend)\//i.test(p) ||
    /Service\.(ts|tsx)$/i.test(p),
  keep_supabase: (p) => /supabase/i.test(p),
}

function pathsMatchingKind(
  kind: Exclude<ConstraintKind, 'explicit_paths'>,
  knownPaths: Iterable<string>,
  graph: ProjectDependencyGraph
): string[] {
  const out: string[] = []
  for (const path of knownPaths) {
    const node = graph.nodes.get(path)
    const nodeKind = node?.kind ?? 'unknown'
    if (KIND_PATH_PATTERNS[kind](path, nodeKind)) out.push(path)
  }
  return out
}

function allKnownPaths(
  fileMap: ProjectFileMap | undefined,
  extra: string[] = []
): string[] {
  const s = new Set<string>(extra)
  if (fileMap) {
    for (const p of fileMap.existingPaths) s.add(p)
  }
  return [...s]
}

/**
 * Parse NL + explicit path constraints from the user objective.
 */
export function parseEditConstraints(
  objective: string,
  opts?: {
    fileMap?: ProjectFileMap
    fileContents?: Record<string, string>
    extraPaths?: string[]
  }
): EditConstraintPolicy {
  const kinds: ConstraintKind[] = []
  const forbidden = new Set<string>()
  const explicitAllowed = [
    ...new Set([
      ...extractPathsWithExtensions(objective),
      ...extractScopedEditFiles(objective),
      ...(parseUserAllowedPathsFromTask(objective) ?? []),
    ]),
  ]
  for (const p of parseUserExcludedPathsFromTask(objective)) forbidden.add(p)

  if (UI_ONLY_RE.test(objective)) kinds.push('ui_only')
  if (CSS_ONLY_RE.test(objective)) kinds.push('css_only')
  if (NO_AUTH_RE.test(objective)) kinds.push('no_auth')
  if (NO_STORAGE_RE.test(objective)) kinds.push('no_storage')
  if (NO_BACKEND_RE.test(objective)) kinds.push('no_backend')
  if (KEEP_SUPABASE_RE.test(objective)) kinds.push('keep_supabase')
  if (explicitAllowed.length) kinds.push('explicit_paths')

  const known = allKnownPaths(opts?.fileMap, opts?.extraPaths ?? [])
  const graph =
    opts?.fileContents && Object.keys(opts.fileContents).length > 0
      ? buildProjectDependencyGraph(opts.fileContents)
      : buildProjectDependencyGraph(
          Object.fromEntries(known.map((p) => [p, '']))
        )

  for (const kind of kinds) {
    if (kind === 'explicit_paths' || kind === 'ui_only' || kind === 'css_only') continue
    for (const p of pathsMatchingKind(kind, known, graph)) forbidden.add(p)
  }

  const uiOnlyKind = kinds.includes('ui_only')
  const cssOnlyKind = kinds.includes('css_only')
  if (uiOnlyKind || cssOnlyKind) {
    const allowPattern = cssOnlyKind ? KIND_PATH_PATTERNS.css_only : KIND_PATH_PATTERNS.ui_only
    for (const p of known) {
      const nodeKind = graph.nodes.get(p)?.kind ?? 'unknown'
      if (!allowPattern(p, nodeKind)) forbidden.add(p)
    }
  }

  let allowedPaths: string[] | null = null
  const uiOnly = kinds.includes('ui_only') || kinds.includes('css_only')
  const cssOnly = kinds.includes('css_only')

  if (explicitAllowed.length > 0) {
    allowedPaths = [...new Set(explicitAllowed)]
  } else if (cssOnly || uiOnly) {
    const stylePaths = known.filter(
      (p) =>
        /\.(css|scss|sass|less)$/i.test(p) ||
        (uiOnly && /\/(components?|ui)\//i.test(p) && !isMainAppEntryPath(p))
    )
    if (stylePaths.length > 0) allowedPaths = stylePaths
    else if (cssOnly) {
      allowedPaths = known.filter((p) => /index\.css$/i.test(p))
      if (allowedPaths.length === 0) allowedPaths = ['src/index.css']
    }
  }

  if (uiOnly || cssOnly) {
    for (const p of known) {
      if (isMainAppEntryPath(p) && !explicitAllowed.includes(p)) forbidden.add(p)
    }
  }

  const summaryParts: string[] = []
  if (kinds.length) summaryParts.push(kinds.join(','))
  if (allowedPaths?.length) summaryParts.push(`allow=${allowedPaths.length}`)
  if (forbidden.size) summaryParts.push(`forbid=${forbidden.size}`)

  return {
    allowedPaths,
    forbiddenPaths: [...forbidden],
    kinds,
    uiOnly,
    cssOnly,
    summary: summaryParts.join(' ') || 'none',
  }
}

export function buildConstraintPromptBlock(policy: EditConstraintPolicy): string {
  if (!policy.kinds.length && !policy.forbiddenPaths.length && !policy.allowedPaths) {
    return ''
  }
  const lines = [
    '',
    'USER CONSTRAINTS (mandatory — violating edits will be blocked):',
  ]
  if (policy.uiOnly) lines.push('- UI/visual changes only — do not change app logic, data flow, or auth.')
  if (policy.cssOnly) lines.push('- Stylesheet changes only — prefer src/index.css and component CSS modules.')
  if (policy.allowedPaths?.length) {
    lines.push(`- You may edit ONLY: ${policy.allowedPaths.join(', ')}`)
  }
  if (policy.forbiddenPaths.length) {
    lines.push(`- Do NOT edit: ${policy.forbiddenPaths.slice(0, 12).join(', ')}`)
  }
  return lines.join('\n')
}

export function isPathAllowedByConstraints(
  path: string,
  policy: EditConstraintPolicy
): { ok: boolean; reason?: string } {
  const norm = path.replace(/\\/g, '/')
  if (policy.forbiddenPaths.some((f) => norm === f || norm.startsWith(`${f}/`))) {
    return { ok: false, reason: `forbidden by user constraint: ${norm}` }
  }
  if (policy.allowedPaths && policy.allowedPaths.length > 0) {
    const allowed = policy.allowedPaths.some(
      (a) => norm === a || norm.startsWith(`${a}/`)
    )
    if (!allowed) return { ok: false, reason: `outside allowed scope: ${norm}` }
  }
  return { ok: true }
}

export function filterPatchesByConstraints(
  patches: AgentPatch[],
  policy: EditConstraintPolicy | undefined
): { patches: AgentPatch[]; blocked: string[] } {
  if (!policy || (!policy.allowedPaths && policy.forbiddenPaths.length === 0)) {
    return { patches, blocked: [] }
  }
  const blocked: string[] = []
  const kept = patches.filter((p) => {
    const check = isPathAllowedByConstraints(p.path, policy)
    if (!check.ok) {
      blocked.push(p.path)
      return false
    }
    return true
  })
  return { patches: kept, blocked }
}
