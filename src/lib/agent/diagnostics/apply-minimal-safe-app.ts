import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import {
  getAppCreationFallbackContent,
  shouldUseAppCreationFallback,
} from '@/lib/agent/app-creation-fallback'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { buildFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'

/** Write known-good App.tsx when targeted repair is exhausted. */
export async function tryApplyMinimalSafeAppPatch(opts: {
  projectId: string
  sessionId: string
  path: string
  objective: string
  before: string
  settings?: AppSettings | null
}): Promise<{ ok: true; patch: AgentPatch; path: string } | { ok: false }> {
  const { projectId, sessionId, path, objective, before, settings } = opts
  if (!shouldUseAppCreationFallback({ path, objective, before, settings })) {
    return { ok: false }
  }

  const pre = preflightTsxForWrite(path, getAppCreationFallbackContent(objective, path))
  if (!pre.validation.ok) return { ok: false }

  const patch = await buildFullRewritePatch({
    path,
    fullContent: pre.content,
    before,
    summary: 'Minimal safe calculator App.tsx (TypeScript repair fallback)',
    projectId,
  })
  if (!patch) return { ok: false }

  await applyPatchesToRepo(projectId, sessionId, [patch], {
    objective,
    editStrategy: 'full_regeneration',
  })

  return { ok: true, patch, path: patch.path }
}
