/**
 * Operational use of RunProjectState — routing, repair, constraints, verification.
 */

import type {
  PersistedConstraintSnapshot,
  ProjectFileRole,
  RunProjectState,
  StructuredDiagnostic,
} from '@/types/agent-run'
import type { DomainRunContext } from '@/lib/agent/app-intent'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import {
  buildProjectDependencyGraph,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import {
  type EditConstraintPolicy,
  parseEditConstraints,
} from '@/lib/agent/edit-constraints'
import {
  effectiveRoutingObjective,
  isEffectiveGreenfieldCreate,
  refreshDomainRunContext,
} from '@/lib/agent/run-routing-context'
import { mergeRunProjectState } from '@/lib/agent/run-project-state'

function normPath(p: string): string {
  return p.replace(/\\/g, '/')
}

function diagKey(d: StructuredDiagnostic): string {
  return `${d.file ?? ''}:${d.line ?? 0}:${d.tsCode ?? ''}:${d.message.slice(0, 80)}`
}

/** Merge current + persisted diagnostics (deduped, errors first). */
export function mergeDiagnosticsForRepair(
  current: StructuredDiagnostic[],
  prior: StructuredDiagnostic[] | undefined
): StructuredDiagnostic[] {
  const map = new Map<string, StructuredDiagnostic>()
  for (const d of prior ?? []) map.set(diagKey(d), d)
  for (const d of current) map.set(diagKey(d), d)
  const all = [...map.values()]
  all.sort((a, b) => {
    if (a.severity === 'error' && b.severity !== 'error') return -1
    if (b.severity === 'error' && a.severity !== 'error') return 1
    return 0
  })
  return all
}

export function snapshotConstraintsForState(
  policy: EditConstraintPolicy
): PersistedConstraintSnapshot {
  return {
    allowedPaths: policy.allowedPaths,
    forbiddenPaths: [...policy.forbiddenPaths],
    kinds: [...policy.kinds],
    uiOnly: policy.uiOnly,
    cssOnly: policy.cssOnly,
    summary: policy.summary,
  }
}

function inferRole(path: string, graph: ProjectDependencyGraph): ProjectFileRole {
  const node = graph.nodes.get(path)
  if (isMainAppEntryPath(path)) return 'entry'
  if (/\.(css|scss|sass|less)$/i.test(path)) return 'style'
  if (node?.kind === 'component' || node?.kind === 'screen' || node?.kind === 'route') {
    return 'component'
  }
  if (node?.kind === 'hook') return 'hook'
  if (node?.kind === 'service') return 'service'
  if (node?.kind === 'context') return 'context'
  if (node?.kind === 'lib') return 'lib'
  if (/\/hooks?\//i.test(path)) return 'hook'
  if (/\/(components?|ui)\//i.test(path)) return 'component'
  if (/\/(services?|api)\//i.test(path)) return 'service'
  if (/\/(contexts?|auth)\//i.test(path)) return 'context'
  return 'unknown'
}

export function recordFileRolesInState(
  state: RunProjectState | undefined,
  paths: string[],
  fileContents?: Record<string, string>
): RunProjectState {
  const base = state ?? {
    productIntent: 'app',
    appIntent: 'generic_react_app',
    changedFiles: [],
    createdFiles: [],
    lastDiagnostics: [],
    updatedAt: Date.now(),
  }
  const graph = buildProjectDependencyGraph(
    fileContents ?? Object.fromEntries(paths.map((p) => [p, '']))
  )
  const fileRoles = { ...(base.fileRoles ?? {}) }
  for (const p of paths) {
    fileRoles[normPath(p)] = inferRole(p, graph)
  }
  return mergeRunProjectState(base, { fileRoles })
}

/** Parse NL constraints and merge with persisted user rules. */
export function resolveConstraintsWithProjectState(
  objective: string,
  projectState: RunProjectState | undefined,
  opts?: {
    fileMap?: import('@/lib/agent/project-file-map').ProjectFileMap
    extraPaths?: string[]
  }
): EditConstraintPolicy {
  const fresh = parseEditConstraints(objective, opts)
  const snap = projectState?.persistedConstraints
  if (!snap) return fresh

  const forbidden = new Set([...fresh.forbiddenPaths, ...snap.forbiddenPaths])
  let allowedPaths = fresh.allowedPaths
  if (snap.allowedPaths?.length) {
    if (allowedPaths?.length) {
      const inter = snap.allowedPaths.filter((p) =>
        allowedPaths!.some((a) => normPath(p) === normPath(a) || normPath(p).startsWith(`${normPath(a)}/`))
      )
      allowedPaths = inter.length > 0 ? inter : snap.allowedPaths
    } else {
      allowedPaths = [...snap.allowedPaths]
    }
  }

  const kinds = [...new Set([...fresh.kinds, ...snap.kinds])] as EditConstraintPolicy['kinds']
  return {
    allowedPaths,
    forbiddenPaths: [...forbidden],
    kinds,
    uiOnly: fresh.uiOnly || snap.uiOnly,
    cssOnly: fresh.cssOnly || snap.cssOnly,
    summary: [snap.summary, fresh.summary].filter(Boolean).join(' + ') || 'merged',
  }
}

/**
 * Recompute domain routing from current objective, biased by persisted session state
 * so follow-ups on an existing app do not re-enter greenfield/broad-rebuild modes.
 */
export function resolveDomainRunContextWithState(
  objective: string,
  projectState?: RunProjectState,
  prev?: Pick<DomainRunContext, 'plannedCreates'>
): DomainRunContext {
  const ctx = refreshDomainRunContext(objective, prev)
  const routing = effectiveRoutingObjective(objective)
  const hasPriorWork =
    (projectState?.changedFiles.length ?? 0) > 0 ||
    (projectState?.createdFiles.length ?? 0) > 0

  if (!hasPriorWork) return ctx

  if (!isEffectiveGreenfieldCreate(objective)) {
    const enhancement = isEnhancementIntent(routing)
    return {
      ...ctx,
      runStartedAsGreenfield: false,
      broadUiRebuild: false,
      broadUiDirectGeneration: false,
      enhancementIntent: enhancement,
      repairMode: enhancement ? 'iterativeEnhancement' : 'none',
    }
  }

  return ctx
}

export function touchProjectStateRouting(
  state: RunProjectState | undefined,
  objective: string
): RunProjectState {
  return mergeRunProjectState(state, {
    lastRoutingObjective: effectiveRoutingObjective(objective),
    updatedAt: Date.now(),
  })
}

export function buildVerificationRegressionNote(
  projectState: RunProjectState | undefined,
  currentMissing: string[]
): string {
  const prev = projectState?.lastVerification
  if (!prev?.missingRequired?.length) return ''
  const stillMissing = prev.missingRequired.filter((m) =>
    currentMissing.some((c) => c.includes(m) || m.includes(c))
  )
  if (!stillMissing.length) return ''
  return `\nPRIOR RUN still missing (must fix or explain): ${stillMissing.join('; ')}`
}

export function roleScoreBoost(
  path: string,
  role: ProjectFileRole | undefined,
  routing: string
): number {
  let boost = 0
  if (role === 'component') boost -= 30
  if (role === 'style' && /\b(css|color|theme|style|layout|button)\b/i.test(routing)) {
    boost -= 40
  }
  if (role === 'entry') boost += 120
  if (isMainAppEntryPath(path)) boost += 100
  return boost
}
