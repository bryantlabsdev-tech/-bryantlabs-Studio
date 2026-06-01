import type { AgentPatch } from '@/types/agent'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import { buildPatchWithFallbacks } from '@/lib/agent/surgical-patch-build'
import { isPathInRunCreated } from '@/lib/agent/run-created-files'
import {
  isRunCreatedReactComponent,
  validateRunCreatedFullContent,
} from '@/lib/agent/run-created-component-edit'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface ApplyGreenfieldBundleFileOpts {
  projectId: string
  sessionId: string
  path: string
  fullContent: string
  objective?: string
  allowDiskApply: boolean
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  summary?: string
  onLog?: (line: string) => void
}

export interface ApplyGreenfieldBundleFileResult {
  ok: boolean
  patch?: AgentPatch
  reason?: string
}

export function formatBundleApplyLog(opts: {
  path: string
  runCreatedFile: boolean
  hasFullContent: boolean
  applySucceeded: boolean
}): string {
  return (
    `bundleApplyMode=fullContent runCreatedFile=${opts.runCreatedFile} ` +
    `hasFullContent=${opts.hasFullContent} applyStrategy=full_file_write ` +
    `applySucceeded=${opts.applySucceeded} path=${normalizeRepoPath(opts.path)}`
  )
}

function prepareBundleFileContent(
  path: string,
  raw: string,
  runCreated: boolean
): { ok: true; content: string } | { ok: false; reason: string } {
  const norm = normalizeRepoPath(path) || path

  if (isStylesheetPath(norm)) {
    const prep = prepareCssContentForApply(raw)
    if (!prep.ok) {
      return { ok: false, reason: prep.reason ?? 'invalid_css' }
    }
    return { ok: true, content: prep.content }
  }

  if (isRunCreatedReactComponent(norm, runCreated)) {
    const validated = validateRunCreatedFullContent(norm, raw)
    if (!validated.ok) {
      return { ok: false, reason: validated.errors.join('; ') }
    }
    return { ok: true, content: validated.content }
  }

  if (isReactFile(norm)) {
    return { ok: true, content: preflightTsxForWrite(norm, raw).content }
  }

  return { ok: true, content: raw }
}

/**
 * Greenfield one-shot bundle: always apply bundle fullContent as a full file write.
 * Does not route through edit_file tool validation or surgical find/replace.
 */
export async function applyGreenfieldBundleFile(
  opts: ApplyGreenfieldBundleFileOpts
): Promise<ApplyGreenfieldBundleFileResult> {
  const path = normalizeRepoPath(opts.path) || opts.path
  const runCreated = isPathInRunCreated(
    path,
    opts.runCreatedFiles,
    opts.runCreatedFilePaths
  )
  const hasFullContent = opts.fullContent.trim().length > 0

  const logOutcome = (applySucceeded: boolean) => {
    opts.onLog?.(
      formatBundleApplyLog({
        path,
        runCreatedFile: runCreated,
        hasFullContent,
        applySucceeded,
      })
    )
  }

  logOutcome(false)

  if (!hasFullContent) {
    return { ok: false, reason: 'bundle_missing_full_content' }
  }

  const prepared = prepareBundleFileContent(path, opts.fullContent, runCreated)
  if (!prepared.ok) {
    return { ok: false, reason: prepared.reason }
  }

  const before = (await loadFileContentFromIndex(opts.projectId, path)) ?? ''
  const summary = opts.summary ?? 'Broad UI bundle generation'

  let patch = await buildPatchFromRawSurgical(
    {
      file: path,
      action: before.trim() ? 'update' : 'create',
      summary,
      fullContent: prepared.content,
      allowFullRewrite: true,
    },
    before,
    {
      summary,
      uncertain: false,
      projectId: opts.projectId,
      allowFullRewriteFallback: true,
    }
  )

  if (!patch) {
    const fallback = await buildPatchWithFallbacks(
      {
        file: path,
        fullContent: prepared.content,
        allowFullRewrite: true,
        summary,
      },
      before,
      {
        summary,
        projectId: opts.projectId,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths,
      }
    )
    patch = fallback.patch
    if (!patch) {
      return {
        ok: false,
        reason: fallback.failure?.lastError ?? 'patch_build_failed',
      }
    }
  }

  if (!opts.allowDiskApply) {
    logOutcome(true)
    return { ok: true, patch }
  }

  try {
    await applyPatchesToRepo(opts.projectId, opts.sessionId, [patch], {
      objective: opts.objective,
      editStrategy: 'full_regeneration',
      refreshWorkspace: true,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, reason: msg.slice(0, 240), patch }
  }

  logOutcome(true)
  return { ok: true, patch }
}
