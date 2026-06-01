import type { AgentPatch } from '@/types/agent'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildAgentPatchFromContent } from '@/lib/agent/surgical-patch'
import {
  applyAllTs2322SurgicalPatches,
  collectTs2322DiagnosticsForFile,
  findPrimaryTs2322Diagnostic,
  isTs2322Diagnostic,
  type Ts2322DiagRef,
  type Ts2322LineEdit,
} from '@/lib/agent/diagnostics/ts2322-surgical'
import type { StructuredDiagnostic } from '@/types/agent-run'

export {
  findPrimaryTs2322Diagnostic,
  findAllTs2322Diagnostics,
  isTs2322Diagnostic,
  collectTs2322DiagnosticsForFile,
} from '@/lib/agent/diagnostics/ts2322-surgical'

function formatTscRemaining(output: string | undefined): string[] {
  if (!output?.trim()) return []
  return output
    .split('\n')
    .filter((l) => /error TS\d+/.test(l))
    .slice(0, 12)
}

export interface Ts2322RepairSuccess {
  ok: true
  patch: AgentPatch
  path: string
  edits: Ts2322LineEdit[]
  tscPassed?: boolean
  tscOutput?: string
  remainingTs2322?: string[]
}

export async function tryApplyAllTs2322SurgicalRepair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  diagnostics?: StructuredDiagnostic[]
  objective?: string
  runTsc?: (projectId: string) => Promise<{ ok: boolean; output?: string }>
}): Promise<
  | Ts2322RepairSuccess
  | { ok: false; reason: string; skipped?: Ts2322DiagRef[] }
> {
  const { projectId, sessionId, path, before, objective } = opts
  if (!isMainAppEntryPath(path)) {
    return { ok: false, reason: 'not_app_entry' }
  }

  const diagRefs = collectTs2322DiagnosticsForFile(path, {
    structured: opts.diagnostics,
    objective,
    fileContent: before,
  })
  if (!diagRefs.length) {
    return { ok: false, reason: 'no_ts2322_diagnostics' }
  }

  const batch = applyAllTs2322SurgicalPatches(before, diagRefs)
  if (!batch) {
    return { ok: false, reason: 'no_surgical_pattern', skipped: diagRefs }
  }

  if (batch.content === before) {
    return { ok: false, reason: 'no_content_change', skipped: batch.skipped }
  }

  const summary = `Fix TS2322: ${batch.edits.map((e) => `line ${e.line}`).join(', ')}`
  const patch = buildAgentPatchFromContent(path, before, batch.content, summary)

  await applyPatchesToRepo(projectId, sessionId, [patch], {
    objective,
    editStrategy: 'surgical_replace',
  })

  let tscPassed: boolean | undefined
  let tscOutput: string | undefined
  let remainingTs2322: string[] | undefined

  if (opts.runTsc) {
    const tsc = await opts.runTsc(projectId)
    tscPassed = tsc.ok
    tscOutput = tsc.output
    remainingTs2322 = formatTscRemaining(tsc.output).filter((l) =>
      /TS2322|TS2345/.test(l)
    )
  }

  return {
    ok: true,
    patch,
    path: patch.path,
    edits: batch.edits,
    tscPassed,
    tscOutput,
    remainingTs2322,
  }
}
