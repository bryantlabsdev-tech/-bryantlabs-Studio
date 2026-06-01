import type { AgentPatch } from '@/types/agent'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import {
  isTs2454Diagnostic,
  parseTs2454Variable,
  tryBuildTs2454SurgicalPatch,
} from '@/lib/agent/diagnostics/ts2454-surgical'
import type { StructuredDiagnostic } from '@/types/agent-run'

export function findPrimaryTs2454Diagnostic(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic | undefined {
  return diags.find((d) => d.severity === 'error' && isTs2454Diagnostic(d))
}

/** Apply a surgical patch for TS2454 when an uninitialized `let` is found in the function block. */
export async function tryApplyTs2454SurgicalRepair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  line?: number
  variableName?: string
  objective?: string
}): Promise<
  | { ok: true; patch: AgentPatch; path: string }
  | { ok: false; reason: string }
> {
  const { projectId, sessionId, path, before, line, objective } = opts
  if (!isMainAppEntryPath(path)) {
    return { ok: false, reason: 'not_app_entry' }
  }

  const variableName =
    opts.variableName ??
    (objective ? parseTs2454Variable(objective) : undefined) ??
    'result'

  const surgical = tryBuildTs2454SurgicalPatch({
    fileContent: before,
    line,
    variableName,
  })
  if (!surgical) {
    return { ok: false, reason: 'no_surgical_pattern' }
  }

  const patch = await buildPatchFromRawSurgical(
    {
      file: path,
      action: 'update',
      summary: surgical.summary,
      find: surgical.find,
      replace: surgical.replace,
    },
    before,
    { summary: surgical.summary, uncertain: false, projectId }
  )
  if (!patch) return { ok: false, reason: 'patch_build_failed' }

  await applyPatchesToRepo(projectId, sessionId, [patch], {
    objective,
    editStrategy: 'surgical_replace',
  })

  return { ok: true, patch, path: patch.path }
}
