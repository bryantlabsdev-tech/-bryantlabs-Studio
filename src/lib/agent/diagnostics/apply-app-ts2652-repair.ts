import type { AgentPatch } from '@/types/agent'
import { repairAppTs2652Content } from '@/lib/agent/app-tsx-declarations'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'

/** Apply deterministic TS2652 App.tsx fix (duplicate App + default export). */
export async function tryApplyAppTs2652Repair(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  objective?: string
}): Promise<
  | { ok: true; patch: AgentPatch; path: string; steps: string[] }
  | { ok: false; reason: string }
> {
  const { projectId, sessionId, path, before, objective } = opts
  if (!isMainAppEntryPath(path)) {
    return { ok: false, reason: 'not_app_entry' }
  }

  const repaired = repairAppTs2652Content(before)
  if (repaired.errors.length > 0) {
    return { ok: false, reason: repaired.errors[0] ?? 'validation_failed' }
  }
  if (!repaired.repaired && repaired.content === before) {
    return { ok: false, reason: 'no_repair_needed' }
  }

  const validated = validateAppEntryTsxFullContent(path, repaired.content)
  if (!validated.ok) {
    return { ok: false, reason: validated.errors[0] ?? 'app_validation_failed' }
  }

  const pre = preflightTsxForWrite(path, validated.content)
  if (!pre.validation.ok) {
    return { ok: false, reason: 'tsx_preflight_failed' }
  }

  const patch = await buildFullRewritePatch({
    path,
    fullContent: pre.content,
    before,
    summary: 'Repair TS2652 duplicate App declaration (export default App)',
    projectId,
  })
  if (!patch) return { ok: false, reason: 'patch_build_failed' }

  await applyPatchesToRepo(projectId, sessionId, [patch], {
    objective,
    editStrategy: 'surgical_replace',
  })

  return {
    ok: true,
    patch,
    path: patch.path,
    steps: [...repaired.steps, ...validated.steps],
  }
}
