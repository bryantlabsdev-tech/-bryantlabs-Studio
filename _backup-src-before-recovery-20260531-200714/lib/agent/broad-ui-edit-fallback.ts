import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import {
  EMERGENCY_FALLBACK_USED_MESSAGE,
  isEmergencyTemplateFallbackEnabled,
} from '@/lib/agent/emergency-template-fallback'
import { resolveCalculatorBroadUiFallbackContent } from '@/lib/agent/broad-ui-app-policy'
import { isCalculatorTemplateIntent } from '@/lib/agent/jsx-task-intent'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface BroadUiFallbackPatchResult {
  patch: AgentPatch
  summary: string
}

/** Built-in calculator template when broad UI rebuild model edit fails (emergency setting only). */
export async function buildBroadUiCalculatorFallbackPatch(opts: {
  path: string
  before: string
  objective: string | undefined
  projectId?: string
  summary?: string
  settings?: AppSettings | null
}): Promise<BroadUiFallbackPatchResult | null> {
  if (!isEmergencyTemplateFallbackEnabled(opts.settings)) return null
  if (!isCalculatorTemplateIntent(opts.objective)) return null

  const path = normalizeRepoPath(opts.path) || opts.path
  let content = resolveCalculatorBroadUiFallbackContent(path, opts.objective)
  if (!content?.trim()) return null

  if (isStylesheetPath(path)) {
    const prep = prepareCssContentForApply(content)
    if (!prep.ok) return null
    content = prep.content
  } else if (isReactFile(path)) {
    content = preflightTsxForWrite(path, content).content
  }

  const patch = await buildPatchFromRawSurgical(
    {
      file: path,
      fullContent: content,
      allowFullRewrite: true,
      summary: opts.summary ?? 'Broad UI rebuild — calculator template fallback',
    },
    opts.before,
    {
      summary: opts.summary ?? 'Calculator template fallback',
      uncertain: false,
      projectId: opts.projectId,
      allowFullRewriteFallback: true,
    }
  )

  if (!patch) return null

  return {
    patch,
    summary: `${EMERGENCY_FALLBACK_USED_MESSAGE} — calculator template for ${path}`,
  }
}
