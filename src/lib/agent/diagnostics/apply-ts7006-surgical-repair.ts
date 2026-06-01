import type { AgentPatch } from '@/types/agent'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildAgentPatchFromContent } from '@/lib/agent/surgical-patch'
import {
  applyAllTs7006SurgicalPatches,
  collectTs7006DiagnosticsForFile,
  findAllTs7006Diagnostics,
  isTs7006Diagnostic,
  type Ts7006DiagRef,
  type Ts7006LineEdit,
} from '@/lib/agent/diagnostics/ts7006-surgical'
import type { StructuredDiagnostic } from '@/types/agent-run'

export { findAllTs7006Diagnostics, collectTs7006DiagnosticsForFile, isTs7006Diagnostic }

function ensureReactImportForKeyboardTypes(content: string): string {
  if (!/\bReact\.KeyboardEvent\b/.test(content)) return content
  if (
    /import\s+React\s+from\s+['"]react['"]/.test(content) ||
    /import\s+\*\s+as\s+React\s+from\s+['"]react['"]/.test(content)
  ) {
    return content
  }
  const reactLine = content.match(/^import\s+.+from\s+['"]react['"]\s*;?\s*$/m)
  if (reactLine) {
    return content.replace(reactLine[0], `import React from 'react'\n${reactLine[0]}`)
  }
  return `import React from 'react'\n${content}`
}

export interface Ts7006RepairFailureDetails {
  reason: string
  editsAttempted: number
  editsApplied: number
  skipped: Ts7006DiagRef[]
  diagnostics: Ts7006DiagRef[]
}

export interface Ts7006RepairSuccess {
  ok: true
  patch: AgentPatch
  path: string
  edits: Ts7006LineEdit[]
  tscPassed?: boolean
  tscOutput?: string
  remainingTs7006?: string[]
}

export function findPrimaryTs7006Diagnostic(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic | undefined {
  return findAllTs7006Diagnostics(diags)[0]
}

function formatTscRemaining(output: string | undefined): string[] {
  if (!output?.trim()) return []
  return output
    .split('\n')
    .filter((l) => /error TS\d+/.test(l))
    .slice(0, 12)
}

/**
 * Apply all TS7006 parameter type annotations in one surgical pass (no model find/replace).
 */
export async function tryApplyAllTs7006SurgicalRepair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  diagnostics?: StructuredDiagnostic[]
  objective?: string
  runTsc?: (projectId: string) => Promise<{ ok: boolean; output?: string }>
}): Promise<
  | Ts7006RepairSuccess
  | { ok: false; reason: string; details?: Ts7006RepairFailureDetails }
> {
  const { projectId, sessionId, path, before, objective } = opts
  if (!isMainAppEntryPath(path)) {
    return { ok: false, reason: 'not_app_entry' }
  }

  const diagRefs = collectTs7006DiagnosticsForFile(path, {
    structured: opts.diagnostics,
    objective,
  })
  if (!diagRefs.length) {
    return {
      ok: false,
      reason: 'no_ts7006_diagnostics',
      details: {
        reason: 'no_ts7006_diagnostics',
        editsAttempted: 0,
        editsApplied: 0,
        skipped: [],
        diagnostics: [],
      },
    }
  }

  const batch = applyAllTs7006SurgicalPatches(before, diagRefs)
  if (!batch) {
    return {
      ok: false,
      reason: 'no_surgical_pattern',
      details: {
        reason: 'no_surgical_pattern',
        editsAttempted: diagRefs.length,
        editsApplied: 0,
        skipped: diagRefs,
        diagnostics: diagRefs,
      },
    }
  }

  const content = ensureReactImportForKeyboardTypes(batch.content)

  if (content === before) {
    return {
      ok: false,
      reason: 'no_content_change',
      details: {
        reason: 'no_content_change',
        editsAttempted: diagRefs.length,
        editsApplied: 0,
        skipped: batch.skipped,
        diagnostics: diagRefs,
      },
    }
  }

  const summary = `Fix TS7006: typed ${batch.edits.length} parameter(s) (${batch.edits.map((e) => e.parameterName).join(', ')})`
  const patch = buildAgentPatchFromContent(path, before, content, summary)

  await applyPatchesToRepo(projectId, sessionId, [patch], {
    objective,
    editStrategy: 'surgical_replace',
  })

  let tscPassed: boolean | undefined
  let tscOutput: string | undefined
  let remainingTs7006: string[] | undefined

  if (opts.runTsc) {
    const tsc = await opts.runTsc(projectId)
    tscPassed = tsc.ok
    tscOutput = tsc.output
    remainingTs7006 = formatTscRemaining(tsc.output).filter((l) =>
      /TS7006/.test(l)
    )
  }

  return {
    ok: true,
    patch,
    path: patch.path,
    edits: batch.edits,
    tscPassed,
    tscOutput,
    remainingTs7006,
  }
}

/** @deprecated Use tryApplyAllTs7006SurgicalRepair — applies one diagnostic only. */
export async function tryApplyTs7006SurgicalRepair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  line?: number
  parameterName?: string
  objective?: string
}): Promise<
  | { ok: true; patch: AgentPatch; path: string }
  | { ok: false; reason: string }
> {
  const structured: StructuredDiagnostic[] = opts.line
    ? [
        {
          id: 'ts7006',
          severity: 'error',
          message:
            opts.objective?.match(/Parameter\s+'\w+'[^.\n]*/)?.[0] ??
            `Parameter '${opts.parameterName ?? 'x'}' implicitly has an 'any' type.`,
          tsCode: 'TS7006',
          file: opts.path,
          line: opts.line,
          source: 'build',
          raw: '',
        },
      ]
    : []

  const result = await tryApplyAllTs7006SurgicalRepair({
    projectId: opts.projectId,
    sessionId: opts.sessionId,
    path: opts.path,
    before: opts.before,
    diagnostics: structured,
    objective: opts.objective,
  })

  if (!result.ok) return { ok: false, reason: result.reason }
  return { ok: true, patch: result.patch, path: result.path }
}
