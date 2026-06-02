/**
 * Phase A — dependency-aware repair planning.
 *
 * Turns build diagnostics + the project dependency graph into an ordered repair
 * plan that is driven by the dependency structure rather than by "whatever file
 * the first compiler error happens to point at":
 *   - missing imported modules become `create_file` actions with compile-safe
 *     stubs that export exactly the bindings their importers expect,
 *   - remaining errors become `fix_file` actions ordered dependencies-first.
 */

import type { StructuredDiagnostic } from '@/types/agent-run'
import {
  buildProjectDependencyGraph,
  suggestPathForSpecifier,
  topologicalOrder,
  type MissingDependency,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'

export interface RepairAction {
  kind: 'create_file' | 'fix_file'
  path: string
  reason: string
  /** Named bindings the file must export (for create_file stubs). */
  expectedExports: string[]
  expectsDefault: boolean
  /** Compile-safe stub content (create_file only). */
  stub?: string
}

export interface DependencyRepairPlan {
  actions: RepairAction[]
  createdPaths: string[]
  fixPaths: string[]
  summary: string
}

const TS2307_RE = /cannot find module ['"]([^'"]+)['"]/i

function isPascal(name: string): boolean {
  return /^[A-Z]/.test(name)
}

function defaultExportNameFromPath(path: string): string {
  const base = (path.split('/').pop() ?? 'Module').replace(/\.(t|j)sx?$/, '')
  const cleaned = base.replace(/[^A-Za-z0-9_$]/g, '')
  return /^[A-Za-z_$]/.test(cleaned) ? cleaned : `Module${cleaned}`
}

/**
 * Build a compile-safe stub module that exports the requested bindings.
 * Stubs are intentionally typed `any` so dependent files keep compiling; they
 * are placeholders to be replaced by real generation/repair.
 */
export function buildStubModule(opts: {
  path: string
  expectedExports: string[]
  expectsDefault: boolean
}): string {
  const isTsx = opts.path.endsWith('.tsx') || opts.path.endsWith('.jsx')
  const isStyle = /\.(css|scss|sass|less)$/.test(opts.path)
  if (isStyle) {
    return `/* Auto-generated stub stylesheet (BLAI dependency-aware repair). */\n`
  }

  const lines: string[] = [
    '// Auto-generated stub by BLAI dependency-aware repair.',
    '// Replace with the real implementation; exports are typed `any` so',
    '// dependents keep compiling until this module is generated.',
    '',
  ]

  for (const name of opts.expectedExports) {
    if (name === 'default') continue
    if (isTsx && isPascal(name)) {
      lines.push(`export function ${name}(_props: any): any {`)
      lines.push('  return null')
      lines.push('}')
    } else if (isPascal(name)) {
      // PascalCase non-tsx export — likely a class/service/type holder.
      lines.push(`export const ${name}: any = (..._args: any[]) => undefined`)
    } else {
      // Callable + indexable placeholder so `x()` and `x.y` both type-check.
      lines.push(`export const ${name}: any = (..._args: any[]) => undefined`)
    }
    lines.push('')
  }

  if (opts.expectsDefault) {
    const name = defaultExportNameFromPath(opts.path)
    if (isTsx && isPascal(name)) {
      lines.push(`export default function ${name}(_props: any): any {`)
      lines.push('  return null')
      lines.push('}')
    } else {
      lines.push(`const ${name}: any = (..._args: any[]) => undefined`)
      lines.push(`export default ${name}`)
    }
  }

  // Ensure the module is never empty (a bare stub still needs an export).
  if (!opts.expectsDefault && opts.expectedExports.filter((e) => e !== 'default').length === 0) {
    lines.push('export {}')
  }

  return lines.join('\n') + '\n'
}

/** Merge missing-dependency records keyed by the file we intend to create. */
function collectMissingTargets(
  missing: MissingDependency[]
): Map<string, { exports: Set<string>; expectsDefault: boolean; importers: Set<string> }> {
  const byTarget = new Map<
    string,
    { exports: Set<string>; expectsDefault: boolean; importers: Set<string> }
  >()
  for (const m of missing) {
    if (!m.suggestedPath) continue
    let entry = byTarget.get(m.suggestedPath)
    if (!entry) {
      entry = { exports: new Set(), expectsDefault: false, importers: new Set() }
      byTarget.set(m.suggestedPath, entry)
    }
    for (const n of m.importedNames) entry.exports.add(n)
    if (m.importsDefault) entry.expectsDefault = true
    entry.importers.add(m.importer)
  }
  return byTarget
}

/**
 * Incorporate TS2307 "cannot find module" diagnostics that the static graph may
 * have missed (e.g. when the importing file itself failed to parse).
 */
function missingFromDiagnostics(
  diagnostics: StructuredDiagnostic[],
  files: Record<string, string>
): MissingDependency[] {
  const out: MissingDependency[] = []
  const known = new Set(Object.keys(files))
  for (const d of diagnostics) {
    if (d.severity !== 'error') continue
    const match = d.message.match(TS2307_RE)
    if (!match) continue
    const specifier = match[1]
    const importer = d.file ?? 'src/App.tsx'
    if (specifier.startsWith('.') || specifier.startsWith('@/') || specifier.startsWith('/')) {
      const suggested = suggestPathForSpecifier(importer, specifier)
      if (suggested && !known.has(suggested)) {
        out.push({
          importer,
          specifier,
          suggestedPath: suggested,
          importedNames: [],
          importsDefault: false,
          typeOnly: false,
        })
      }
    }
  }
  return out
}

/**
 * Produce an ordered, dependency-driven repair plan.
 *
 * Order: create missing modules first (so their dependents can resolve), then
 * fix the remaining error files dependencies-first (topological), so fixing a
 * base module can clear cascaded downstream errors before we touch dependents.
 */
export function planDependencyAwareRepair(opts: {
  graph?: ProjectDependencyGraph
  diagnostics: StructuredDiagnostic[]
  files: Record<string, string>
}): DependencyRepairPlan {
  const graph = opts.graph ?? buildProjectDependencyGraph(opts.files)

  // 1) Missing modules → create_file (merge graph-detected + TS2307-detected).
  const mergedMissing = [...graph.missing, ...missingFromDiagnostics(opts.diagnostics, opts.files)]
  const byTarget = collectMissingTargets(mergedMissing)

  const createActions: RepairAction[] = []
  for (const [path, info] of byTarget) {
    const expectedExports = [...info.exports]
    createActions.push({
      kind: 'create_file',
      path,
      reason: `Missing module imported by ${[...info.importers].slice(0, 3).join(', ')}`,
      expectedExports,
      expectsDefault: info.expectsDefault,
      stub: buildStubModule({
        path,
        expectedExports,
        expectsDefault: info.expectsDefault,
      }),
    })
  }
  createActions.sort((a, b) => a.path.localeCompare(b.path))

  // 2) Remaining error files (excluding missing-module errors) → fix_file,
  //    ordered dependencies-first.
  const createdPaths = new Set(createActions.map((a) => a.path))
  const errorFiles = new Set<string>()
  for (const d of opts.diagnostics) {
    if (d.severity !== 'error' || !d.file) continue
    if (TS2307_RE.test(d.message)) continue // handled by create_file
    if (createdPaths.has(d.file)) continue
    errorFiles.add(d.file)
  }

  const { order } = topologicalOrder(graph)
  const orderIndex = new Map<string, number>()
  order.forEach((p, i) => orderIndex.set(p, i))
  const fixActions: RepairAction[] = [...errorFiles]
    .sort((a, b) => (orderIndex.get(a) ?? 1e9) - (orderIndex.get(b) ?? 1e9))
    .map((path) => ({
      kind: 'fix_file' as const,
      path,
      reason: 'Compiler error in file',
      expectedExports: [],
      expectsDefault: false,
    }))

  const actions = [...createActions, ...fixActions]
  const createdList = createActions.map((a) => a.path)
  const fixList = fixActions.map((a) => a.path)

  return {
    actions,
    createdPaths: createdList,
    fixPaths: fixList,
    summary: `dependency-aware repair: create=${createdList.length} fix=${fixList.length}`,
  }
}
