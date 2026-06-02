/**
 * Integration helper: apply dependency-aware repair by creating the missing
 * modules that the build is failing on (Phase A), so the next compile can
 * resolve them. Stubs are compile-safe placeholders; subsequent generation /
 * repair passes flesh them out.
 */

import type { AgentPatch } from '@/types/agent'
import type { StructuredDiagnostic } from '@/types/agent-run'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import {
  planDependencyAwareRepair,
  type RepairAction,
} from '@/lib/agent/dependency-graph/dependency-aware-repair'
import { buildProjectDependencyGraph } from '@/lib/agent/dependency-graph/project-dependency-graph'

export interface DependencyAwareRepairResult {
  ok: boolean
  createdPaths: string[]
  steps: string[]
  reason?: string
}

/**
 * Create missing imported modules detected from build diagnostics + importer
 * sources. Returns the list of created paths (caller should re-run the build).
 */
export async function tryApplyDependencyAwareRepair(opts: {
  projectId: string
  sessionId: string
  diagnostics: StructuredDiagnostic[]
  /** Existing project paths (used so resolution doesn't recreate real files). */
  knownPaths: string[]
  /** Load current content for a path (importers we need to parse). */
  loadFile: (path: string) => Promise<string | null>
  objective?: string
  /** Hard cap on files created in a single pass. */
  maxCreate?: number
}): Promise<DependencyAwareRepairResult> {
  const maxCreate = opts.maxCreate ?? 12

  // Build an in-memory file map: importer contents (for import parsing) plus
  // empty placeholders for every known path so resolution treats them as
  // existing and we don't propose recreating them.
  const files: Record<string, string> = {}
  for (const p of opts.knownPaths) files[p] = files[p] ?? ''

  const importerPaths = new Set<string>()
  for (const d of opts.diagnostics) {
    if (d.file) importerPaths.add(d.file)
  }
  for (const p of importerPaths) {
    const content = await opts.loadFile(p)
    if (content != null) files[p] = content
  }

  const graph = buildProjectDependencyGraph(files)
  const plan = planDependencyAwareRepair({
    graph,
    diagnostics: opts.diagnostics,
    files,
  })

  const creates = plan.actions
    .filter((a): a is RepairAction => a.kind === 'create_file')
    .filter((a) => !opts.knownPaths.includes(a.path))
    .slice(0, maxCreate)

  if (creates.length === 0) {
    return { ok: false, createdPaths: [], steps: [], reason: 'no_missing_modules' }
  }

  const createdPaths: string[] = []
  const steps: string[] = []
  const patches: AgentPatch[] = []

  for (const action of creates) {
    let content = action.stub ?? 'export {}\n'
    const isTsx = action.path.endsWith('.tsx') || action.path.endsWith('.jsx')
    if (isTsx) {
      const pre = preflightTsxForWrite(action.path, content)
      if (pre.validation.ok) content = pre.content
    }
    const patch = await buildFullRewritePatch({
      path: action.path,
      fullContent: content,
      before: '',
      summary: `Create missing module ${action.path} (dependency-aware repair)`,
      projectId: opts.projectId,
    })
    if (!patch) continue
    patches.push(patch)
    createdPaths.push(action.path)
    steps.push(`create ${action.path} [${action.expectedExports.join(', ') || (action.expectsDefault ? 'default' : 'stub')}]`)
  }

  if (patches.length === 0) {
    return { ok: false, createdPaths: [], steps, reason: 'patch_build_failed' }
  }

  await applyPatchesToRepo(opts.projectId, opts.sessionId, patches, {
    objective: opts.objective,
    editStrategy: 'surgical_replace',
  })

  return { ok: true, createdPaths, steps }
}
