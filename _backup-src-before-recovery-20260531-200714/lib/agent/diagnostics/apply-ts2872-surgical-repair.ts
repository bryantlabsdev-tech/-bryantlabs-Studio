import type { AgentPatch } from '@/types/agent'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import { isTs2872Diagnostic, tryBuildTs2872SurgicalPatch } from '@/lib/agent/diagnostics/ts2872-surgical'
import type { StructuredDiagnostic } from '@/types/agent-run'

export function findPrimaryTs2872Diagnostic(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic | undefined {
  return diags.find((d) => d.severity === 'error' && isTs2872Diagnostic(d))
}

/** Apply a single-line surgical patch for TS2872 when pattern is recognized. */
export async function tryApplyTs2872SurgicalRepair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  line?: number
  objective?: string
}): Promise<
  | { ok: true; patch: AgentPatch; path: string }
  | { ok: false; reason: string }
> {
  const { projectId, sessionId, path, before, line, objective } = opts
  if (!isMainAppEntryPath(path)) {
    return { ok: false, reason: 'not_app_entry' }
  }

  const surgical = tryBuildTs2872SurgicalPatch({ fileContent: before, line })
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
