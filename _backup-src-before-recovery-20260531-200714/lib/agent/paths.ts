import type {
  AgentPlan,
  AgentPlanFile,
  AgentPlanStep,
  PathConfidenceLabel,
  RiskLevel,
} from '@/types/agent'
import { classifyProposedPlanPath } from '@/lib/agent/new-file-policy'
import { filterEditablePaths, isPathEditable } from '@/lib/agent/safety'
import { db } from '@/db/database'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { enrichPlanWithSemanticRemap } from '@/lib/agent/plan-grounding'

export interface IndexedPathEntry {
  pathId: string
  path: string
  name: string
  extension: string
}

export interface IndexedPathCatalog {
  projectId: string
  entries: IndexedPathEntry[]
  pathSet: Set<string>
  byBasename: Map<string, string[]>
  byNormalized: Map<string, string>
}

export interface ResolvedPath {
  requestedPath: string
  resolvedPath: string | null
  pathConfidence: PathConfidenceLabel
  pathId: string | null
  originalPath?: string
  matchReason?: string
}

export interface HomepageCandidate {
  path: string
  pathId: string
  framework: string
  score: number
}

export interface PlanGroundingResult {
  plan: AgentPlan
  rejected: { path: string; reason: string }[]
  hasNotFound: boolean
}

/** Strip Next.js route groups like (app) for comparison only */
function stripRouteGroups(p: string): string {
  return p.replace(/\/\([^/]+\)/g, '')
}

function pathSegments(p: string): string[] {
  return p.replace(/\\/g, '/').split('/').filter(Boolean)
}

export interface ResolveIndexedPathOptions {
  /** When true, disallow fuzzy segment guesses (plan/patch grounding). */
  strict?: boolean
}

function segmentSimilarity(a: string, b: string): number {
  const sa = pathSegments(stripRouteGroups(a))
  const sb = pathSegments(stripRouteGroups(b))
  const max = Math.max(sa.length, sb.length, 1)
  let matches = 0
  for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
    const x = sa[sa.length - 1 - i]
    const y = sb[sb.length - 1 - i]
    if (x === y) matches++
    else if (x?.replace(/\.(tsx|jsx|ts|js)$/, '') === y?.replace(/\.(tsx|jsx|ts|js)$/, '')) matches += 0.5
  }
  return matches / max
}

/** Next index.* → page.* in same directory prefix */
function indexToPageAlternate(candidate: string, catalog: IndexedPathCatalog): string | null {
  const norm = normalizeRepoPath(candidate)
  const m = norm.match(/^(.*)\/index\.(tsx|jsx|ts|js)$/)
  if (!m) return null
  const pagePath = `${m[1]}/page.${m[2]}`
  if (catalog.pathSet.has(pagePath)) return pagePath
  const stripped = stripRouteGroups(pagePath)
  return catalog.byNormalized.get(stripped) ?? null
}

export async function loadIndexedPathCatalog(projectId: string): Promise<IndexedPathCatalog> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const entries: IndexedPathEntry[] = []
  const pathSet = new Set<string>()
  const byBasename = new Map<string, string[]>()
  const byNormalized = new Map<string, string>()

  for (const f of files) {
    if (!isPathEditable(f.path)) continue
    const path = normalizeRepoPath(f.path)
    const pathId = path
    entries.push({
      pathId,
      path,
      name: f.name,
      extension: f.extension,
    })
    pathSet.add(path)
    const base = path.split('/').pop() ?? path
    const list = byBasename.get(base) ?? []
    list.push(path)
    byBasename.set(base, list)
    byNormalized.set(stripRouteGroups(path), path)
    byNormalized.set(path, path)
  }

  return { projectId, entries, pathSet, byBasename, byNormalized }
}

function basenameMatchesRequest(requested: string, resolved: string): boolean {
  const rb = requested.split('/').pop()?.toLowerCase()
  const pb = resolved.split('/').pop()?.toLowerCase()
  return Boolean(rb && pb && rb === pb)
}

export function validateProposedNewFilePath(
  path: string,
  catalog: IndexedPathCatalog,
  task?: string
): { ok: boolean; reason?: string } {
  const classification = classifyProposedPlanPath(path, catalog, task, {
    explicitNewFile: true,
  })
  if (classification.kind === 'new_file') return { ok: true }
  if (classification.kind === 'existing') {
    return { ok: false, reason: 'Path already exists in index — do not set newFile' }
  }
  return { ok: false, reason: classification.reason }
}

export function resolveIndexedPath(
  candidate: string,
  catalog: IndexedPathCatalog,
  opts?: ResolveIndexedPathOptions
): ResolvedPath {
  const strict = opts?.strict !== false
  const requested = normalizeRepoPath(candidate)
  if (!requested) {
    return {
      requestedPath: candidate,
      resolvedPath: null,
      pathConfidence: 'NOT FOUND',
      pathId: null,
      matchReason: 'Empty path',
    }
  }

  if (catalog.pathSet.has(requested)) {
    return {
      requestedPath: requested,
      resolvedPath: requested,
      pathConfidence: 'VERIFIED PATH',
      pathId: requested,
      matchReason: 'Exact match in repo index',
    }
  }

  const stripped = stripRouteGroups(requested)
  const byNorm = catalog.byNormalized.get(stripped)
  if (byNorm && catalog.pathSet.has(byNorm)) {
    return {
      requestedPath: requested,
      resolvedPath: byNorm,
      pathConfidence: 'INFERRED PATH',
      pathId: byNorm,
      originalPath: requested,
      matchReason: 'Matched after removing route-group segments like (app)',
    }
  }

  const pageAlt = indexToPageAlternate(requested, catalog)
  if (pageAlt) {
    return {
      requestedPath: requested,
      resolvedPath: pageAlt,
      pathConfidence: 'INFERRED PATH',
      pathId: pageAlt,
      originalPath: requested,
      matchReason: 'Resolved index.* to App Router page.* in same folder',
    }
  }

  const basename = requested.split('/').pop() ?? requested
  const basenameHits = catalog.byBasename.get(basename) ?? []
  if (basenameHits.length === 1 && basenameMatchesRequest(requested, basenameHits[0]!)) {
    return {
      requestedPath: requested,
      resolvedPath: basenameHits[0]!,
      pathConfidence: 'INFERRED PATH',
      pathId: basenameHits[0]!,
      originalPath: requested !== basenameHits[0] ? requested : undefined,
      matchReason: 'Same filename in repo index',
    }
  }

  if (!strict) {
    let best: { path: string; score: number } | null = null
    for (const entry of catalog.entries) {
      const score = segmentSimilarity(requested, entry.path)
      if (score >= 0.55 && (!best || score > best.score)) {
        best = { path: entry.path, score }
      }
    }
    if (best && best.score >= 0.65) {
      return {
        requestedPath: requested,
        resolvedPath: best.path,
        pathConfidence: 'INFERRED PATH',
        pathId: best.path,
        originalPath: requested,
        matchReason: `Fuzzy path similarity (${Math.round(best.score * 100)}%)`,
      }
    }
  }

  return {
    requestedPath: requested,
    resolvedPath: null,
    pathConfidence: 'NOT FOUND',
    pathId: null,
    originalPath: requested,
    matchReason: 'No matching path in indexed repository',
  }
}

export function detectHomepageCandidates(catalog: IndexedPathCatalog): HomepageCandidate[] {
  const candidates: HomepageCandidate[] = []

  for (const entry of catalog.entries) {
    const p = entry.path
    let score = 0
    let framework = ''

    if (/^(src\/)?app\/page\.(tsx|jsx)$/.test(p)) {
      score = 100
      framework = 'Next.js App Router (app/page)'
    } else if (/^app\/page\.(tsx|jsx)$/.test(p)) {
      score = 100
      framework = 'Next.js App Router (app/page)'
    } else if (/\/app\/page\.(tsx|jsx)$/.test(p)) {
      score = 92
      framework = 'Next.js App Router (nested app/page)'
    } else if (/^(src\/)?pages\/index\.(tsx|jsx)$/.test(p)) {
      score = 95
      framework = 'Next.js Pages Router'
    } else if (/^src\/App\.(tsx|jsx)$/.test(p)) {
      score = 88
      framework = 'React/Vite root App'
    } else if (/^src\/main\.(tsx|jsx|ts|js)$/.test(p)) {
      score = 82
      framework = 'Vite entry (main)'
    } else if (/^index\.(tsx|jsx|html)$/.test(p) || /^src\/index\.(tsx|jsx)$/.test(p)) {
      score = 78
      framework = 'Root index entry'
    } else if (/^app\/index\.(tsx|jsx)$/.test(p) || /^src\/app\/index\.(tsx|jsx)$/.test(p)) {
      score = 85
      framework = 'Expo Router / app index'
    } else if (/\/\(tabs\)\/index\.(tsx|jsx)$/.test(p) || /\/\(tabs\)\/page\.(tsx|jsx)$/.test(p)) {
      score = 80
      framework = 'Expo Router tabs entry'
    } else if (/\/screens\/Home\.(tsx|jsx)$/.test(p) || /\/HomeScreen\.(tsx|jsx)$/.test(p)) {
      score = 75
      framework = 'React Native home screen'
    }

    if (score > 0) {
      candidates.push({
        path: p,
        pathId: entry.pathId,
        framework,
        score,
      })
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 12)
}

export function buildIndexedPathsPromptBlock(
  catalog: IndexedPathCatalog,
  task: string,
  maxPaths = 120
): string {
  const homepages = detectHomepageCandidates(catalog)
  const taskTokens = task
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 2)

  const ranked = [...catalog.entries]
    .map((e) => {
      let score = 0
      const lower = e.path.toLowerCase()
      for (const t of taskTokens) {
        if (lower.includes(t)) score += 3
      }
      if (/page\.(tsx|jsx)$/.test(lower)) score += 2
      if (/components?\//.test(lower)) score += 1
      return { ...e, score }
    })
    .sort((a, b) => b.score - a.score)

  const paths = ranked.slice(0, maxPaths).map((e) => e.path)
  const homepageBlock =
    homepages.length > 0
      ? homepages.map((h) => `- ${h.path} (${h.framework}, id=${h.pathId})`).join('\n')
      : '(none detected — pick from ALLOWED PATHS only)'

  return `INDEXED REPOSITORY PATHS (existing files — copy exactly for edits):
${paths.join('\n')}

HOMEPAGE / MAIN SCREEN CANDIDATES (from indexed structure only):
${homepageBlock}

PATH RULES:
- EXISTING files: paths MUST match ALLOWED PATHS above exactly
- NEW files (componentization / UI refactor): use repo-relative paths under src/ with "newFile": true
  Example: { "path": "src/components/IncrementButton.tsx", "reason": "extract button", "risk": "low", "newFile": true }
  Valid new paths: src/**/*.tsx, src/**/*.jsx, src/**/*.css, src/**/*.scss
- Parent folder must exist (e.g. src/ or src/components/ implied by other src/ files)
- NEVER invent backend paths (api/, server/, services/, backend/) for UI tasks
- NEVER invent folders like (app) unless that exact segment appears in an allowed path
- NEVER use index.tsx for App Router unless it appears in allowed paths; prefer app/page.tsx when listed
- Component names (Counter, Todo) are NOT paths unless listed or marked newFile with a valid src/ path`
}

function groundPlanFile(
  raw: { path?: string; reason?: string; risk?: string; newFile?: boolean },
  catalog: IndexedPathCatalog,
  strict: boolean,
  task?: string
): { file: AgentPlanFile | null; rejected?: string } {
  const pathRaw = raw.path ?? ''
  const classification = classifyProposedPlanPath(pathRaw, catalog, task, {
    explicitNewFile: raw.newFile === true,
  })

  if (classification.kind === 'new_file') {
    const norm = classification.path
    return {
      file: {
        path: norm,
        reason: raw.reason ?? classification.reason,
        risk: (raw.risk === 'high' || raw.risk === 'medium' ? raw.risk : 'low') as RiskLevel,
        newFile: true,
        pathConfidence:
          classification.confidence === 'high' ? 'VERIFIED PATH' : 'INFERRED PATH',
        pathId: norm,
        originalPath: pathRaw !== norm ? pathRaw : undefined,
      },
    }
  }

  if (classification.kind === 'reject') {
    return {
      file: null,
      rejected: `${pathRaw}: ${classification.reason}`,
    }
  }

  const resolved = resolveIndexedPath(pathRaw, catalog, { strict })
  if (!resolved.resolvedPath) {
    return {
      file: null,
      rejected: `${pathRaw}: NOT FOUND in repo index`,
    }
  }
  return {
    file: {
      path: resolved.resolvedPath,
      reason: raw.reason ?? '',
      risk: (raw.risk === 'high' || raw.risk === 'medium' ? raw.risk : 'low') as RiskLevel,
      pathConfidence: resolved.pathConfidence,
      pathId: resolved.pathId ?? resolved.resolvedPath,
      originalPath:
        resolved.originalPath && resolved.originalPath !== resolved.resolvedPath
          ? resolved.originalPath
          : undefined,
    },
  }
}

function groundStepFiles(
  files: string[],
  catalog: IndexedPathCatalog,
  strict: boolean,
  task?: string,
  allowedNewPaths?: Set<string>
): {
  files: string[]
  rejected: string[]
} {
  const out: string[] = []
  const rejected: string[] = []
  const seen = new Set<string>()

  for (const f of files) {
    const norm = normalizeRepoPath(f)
    if (allowedNewPaths?.has(norm)) {
      if (!seen.has(norm)) {
        seen.add(norm)
        out.push(norm)
      }
      continue
    }

    const classification = classifyProposedPlanPath(f, catalog, task)
    if (classification.kind === 'new_file') {
      if (!seen.has(classification.path)) {
        seen.add(classification.path)
        out.push(classification.path)
      }
      continue
    }

    const r = resolveIndexedPath(f, catalog, { strict })
    if (!r.resolvedPath) {
      rejected.push(`${f}: ${classification.kind === 'reject' ? classification.reason : 'NOT FOUND'}`)
      continue
    }
    if (!seen.has(r.resolvedPath)) {
      seen.add(r.resolvedPath)
      out.push(r.resolvedPath)
    }
  }
  return { files: filterEditablePaths(out), rejected }
}

export function groundAgentPlan(
  plan: AgentPlan,
  catalog: IndexedPathCatalog,
  opts?: { strict?: boolean; task?: string }
): PlanGroundingResult {
  const strict = opts?.strict !== false
  const task = opts?.task
  const rejected: { path: string; reason: string }[] = []
  const filesLikelyChanged: AgentPlanFile[] = []

  for (const f of plan.filesLikelyChanged) {
    const g = groundPlanFile(f, catalog, strict, task)
    if (g.file) filesLikelyChanged.push(g.file)
    else if (g.rejected) rejected.push({ path: f.path, reason: g.rejected })
  }

  const allowedNewPaths = new Set(
    filesLikelyChanged.filter((f) => f.newFile).map((f) => normalizeRepoPath(f.path))
  )

  const steps: AgentPlanStep[] = plan.steps.map((s) => {
    const { files, rejected: stepRejected } = groundStepFiles(
      s.files ?? [],
      catalog,
      strict,
      task,
      allowedNewPaths
    )
    for (const r of stepRejected) {
      rejected.push({ path: r.split(':')[0] ?? r, reason: r })
    }
    return { ...s, files }
  })

  const extraRisks = rejected.length
    ? [`${rejected.length} planned path(s) removed — not in repo index: ${rejected.map((x) => x.path).join(', ')}`]
    : []

  return {
    plan: {
      ...plan,
      steps,
      filesLikelyChanged,
      risks: [...(plan.risks ?? []), ...extraRisks],
    },
    rejected,
    hasNotFound: rejected.length > 0,
  }
}

export function validatePlanPaths(
  plan: AgentPlan,
  catalog: IndexedPathCatalog,
  task?: string
): string[] {
  const errors: string[] = []
  const newFilePaths = new Set(
    plan.filesLikelyChanged.filter((f) => f.newFile).map((f) => normalizeRepoPath(f.path))
  )

  for (const f of plan.filesLikelyChanged) {
    if (f.newFile) {
      const check = validateProposedNewFilePath(f.path, catalog, task)
      if (!check.ok) errors.push(`filesLikelyChanged: ${f.path} ${check.reason}`)
      continue
    }
    if (!catalog.pathSet.has(f.path)) {
      errors.push(`filesLikelyChanged: ${f.path} not in index`)
    }
    if (f.pathConfidence === 'NOT FOUND') {
      errors.push(`filesLikelyChanged: ${f.path} NOT FOUND`)
    }
  }
  for (const s of plan.steps) {
    for (const file of s.files) {
      const norm = normalizeRepoPath(file)
      if (newFilePaths.has(norm)) continue
      if (!catalog.pathSet.has(norm)) {
        const c = classifyProposedPlanPath(norm, catalog, task)
        if (c.kind !== 'new_file') {
          errors.push(`step ${s.order}: ${file} not in index`)
        }
      }
    }
  }
  return errors
}

export interface GroundAgentPlanAsyncResult extends PlanGroundingResult {
  remapped: { from: string; to: string }[]
}

/** Strict grounding + optional semantic remap for rejected component paths. */
export async function groundAgentPlanAsync(
  plan: AgentPlan,
  catalog: IndexedPathCatalog,
  projectId: string,
  task: string
): Promise<GroundAgentPlanAsyncResult> {
  let result = groundAgentPlan(plan, catalog, { strict: true, task })
  if (!result.hasNotFound || !result.rejected.length) {
    return { ...result, remapped: [] }
  }

  const remapCandidates = result.rejected.filter((r) => {
    const c = classifyProposedPlanPath(r.path, catalog, task)
    return c.kind === 'reject'
  })
  const enriched = await enrichPlanWithSemanticRemap(
    result.plan,
    projectId,
    task,
    catalog,
    remapCandidates
  )
  if (!enriched.remapped.length) {
    return { ...result, remapped: [] }
  }

  result = groundAgentPlan(enriched.plan, catalog, { strict: true, task })
  const extraRisks = enriched.remapped.map((m) => `Remapped ${m.from} → ${m.to}`)
  return {
    ...result,
    plan: {
      ...result.plan,
      risks: [...result.plan.risks, ...extraRisks],
    },
    remapped: enriched.remapped,
  }
}

export function getAllowedPatchPaths(plan: AgentPlan, catalog: IndexedPathCatalog): string[] {
  const fromPlan = [
    ...plan.filesLikelyChanged.map((f) => f.path),
    ...plan.steps.flatMap((s) => s.files),
  ]
  return filterEditablePaths(
    [...new Set(fromPlan.filter((p) => catalog.pathSet.has(p)))]
  )
}

export class PlanPathGroundingError extends Error {
  readonly rejected: { path: string; reason: string }[]
  readonly allowedSample: string[]
  readonly semanticSuggestions: { path: string; snippet: string }[]

  constructor(
    message: string,
    rejected: { path: string; reason: string }[],
    allowedSample: string[],
    semanticSuggestions: { path: string; snippet: string }[] = []
  ) {
    super(message)
    this.name = 'PlanPathGroundingError'
    this.rejected = rejected
    this.allowedSample = allowedSample
    this.semanticSuggestions = semanticSuggestions
  }
}
