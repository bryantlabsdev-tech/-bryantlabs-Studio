/**
 * Phase B — multi-file batch repair grouping.
 *
 * Instead of letting the first compiler error drive a single-file repair, this
 * collects ALL build errors and groups them by root cause so related files can
 * be repaired together in one cycle:
 *   - missing_module  : TS2307 — one group per missing specifier (all importers)
 *   - missing_export  : TS2305/TS2724 — module exists but a binding is missing
 *   - type_error      : TS2322/TS2345/TS7006/etc — grouped per file
 *   - syntax          : TS1xxx — grouped per file
 *   - other           : everything else
 */

import type { StructuredDiagnostic } from '@/types/agent-run'
import {
  getDependents,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'

export type RepairRootCause =
  | 'missing_module'
  | 'missing_export'
  | 'type_error'
  | 'syntax'
  | 'other'

export interface RepairGroup {
  rootCause: RepairRootCause
  /** Stable signature for dedupe/repeat detection. */
  signature: string
  /** Files that should be repaired together for this group. */
  files: string[]
  diagnostics: StructuredDiagnostic[]
  /** Human-readable label for prompts/logs. */
  label: string
}

const TS2307_RE = /cannot find module ['"]([^'"]+)['"]/i
const MISSING_EXPORT_RE =
  /module ['"]([^'"]+)['"] has no exported member ['"]([^'"]+)['"]|has no exported member/i

function classifyRootCause(d: StructuredDiagnostic): RepairRootCause {
  const code = d.tsCode ?? ''
  if (TS2307_RE.test(d.message) || code === 'TS2307') return 'missing_module'
  if (MISSING_EXPORT_RE.test(d.message) || code === 'TS2305' || code === 'TS2724')
    return 'missing_export'
  if (/^TS1\d{3}$/.test(code) || /';' expected|expression expected|unexpected token/i.test(d.message))
    return 'syntax'
  if (
    code === 'TS2322' ||
    code === 'TS2345' ||
    code === 'TS7006' ||
    code === 'TS2339' ||
    code === 'TS2769' ||
    /is not assignable to|implicitly has an|does not exist on type/i.test(d.message)
  )
    return 'type_error'
  return 'other'
}

function specifierFromMessage(d: StructuredDiagnostic): string | null {
  const mod = d.message.match(TS2307_RE)
  if (mod) return mod[1]
  const exp = d.message.match(/module ['"]([^'"]+)['"] has no exported member/i)
  if (exp) return exp[1]
  return null
}

/**
 * Group diagnostics by root cause. When a dependency graph is supplied, a
 * file's known dependents are pulled into its repair group so a base-file change
 * is repaired together with the files it breaks.
 */
export function groupDiagnosticsByRootCause(
  diagnostics: StructuredDiagnostic[],
  graph?: ProjectDependencyGraph
): RepairGroup[] {
  const errors = diagnostics.filter((d) => d.severity === 'error')
  const groups = new Map<string, RepairGroup>()

  const keyFor = (cause: RepairRootCause, d: StructuredDiagnostic): string => {
    if (cause === 'missing_module' || cause === 'missing_export') {
      const spec = specifierFromMessage(d) ?? d.file ?? 'unknown'
      return `${cause}:${spec}`
    }
    return `${cause}:${d.file ?? 'project'}`
  }

  for (const d of errors) {
    const cause = classifyRootCause(d)
    const key = keyFor(cause, d)
    let group = groups.get(key)
    if (!group) {
      group = {
        rootCause: cause,
        signature: key,
        files: [],
        diagnostics: [],
        label: '',
      }
      groups.set(key, group)
    }
    group.diagnostics.push(d)
    if (d.file && !group.files.includes(d.file)) group.files.push(d.file)
  }

  // Expand type/syntax groups with known dependents so related files repair together.
  if (graph) {
    for (const group of groups.values()) {
      if (group.rootCause === 'missing_module') continue
      const extra = new Set<string>()
      for (const f of group.files) {
        for (const dep of getDependents(graph, f)) extra.add(dep)
      }
      for (const f of extra) if (!group.files.includes(f)) group.files.push(f)
    }
  }

  for (const group of groups.values()) {
    group.label = buildGroupLabel(group)
  }

  // Order: missing_module → missing_export → syntax → type_error → other.
  const rank: Record<RepairRootCause, number> = {
    missing_module: 0,
    missing_export: 1,
    syntax: 2,
    type_error: 3,
    other: 4,
  }
  return [...groups.values()].sort(
    (a, b) =>
      rank[a.rootCause] - rank[b.rootCause] || a.signature.localeCompare(b.signature)
  )
}

function buildGroupLabel(group: RepairGroup): string {
  const n = group.diagnostics.length
  const files = group.files.length
  switch (group.rootCause) {
    case 'missing_module':
      return `Missing module (${n} error(s) across ${files} file(s))`
    case 'missing_export':
      return `Missing export (${n} error(s))`
    case 'syntax':
      return `Syntax error(s) in ${files} file(s)`
    case 'type_error':
      return `Type error(s): ${n} across ${files} file(s)`
    default:
      return `${n} error(s) in ${files} file(s)`
  }
}

/** All files implicated by the highest-priority repair group (one batch cycle). */
export function nextRepairBatch(
  diagnostics: StructuredDiagnostic[],
  graph?: ProjectDependencyGraph
): RepairGroup | null {
  const groups = groupDiagnosticsByRootCause(diagnostics, graph)
  return groups[0] ?? null
}

/** Combined signature of all groups — for repeated-failure detection. */
export function repairBatchSignature(
  diagnostics: StructuredDiagnostic[],
  graph?: ProjectDependencyGraph
): string {
  return groupDiagnosticsByRootCause(diagnostics, graph)
    .map((g) => g.signature)
    .join('|')
}
