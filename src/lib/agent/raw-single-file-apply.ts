import type { AgentPatch } from '@/types/agent'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { LOCAL_FIRST_ENFORCED } from '@/config/local-first'
import { ELECTRON_WRITE_REQUIRED_MESSAGE } from '@/lib/local-runtime'
import { getRepoHandle, ensureReadPermission } from '@/lib/repo/handles'
import { incrementalReindexFiles } from '@/lib/agent/repo-intelligence/index-cache'
import { refreshWorkspaceAfterPatchApply } from '@/lib/agent/patch-review'
import { assertPatchSafe } from '@/lib/agent/safety'
import { generateId } from '@/lib/utils'
import { isForbiddenBlaiRootAppWrite } from '@/lib/agent/greenfield-child-project'
import { useDesktopStore } from '@/store/useDesktopStore'

export const FILE_WRITE_FAILED = 'file_write_failed'

export function formatRawSingleFileApplyStartedLog(path: string): string {
  return `rawSingleFileApplyStarted path=${normalizeRepoPath(path) || path}`
}

export function formatRawSingleFileApplySucceededLog(succeeded: boolean): string {
  return `rawSingleFileApplySucceeded=${succeeded}`
}

export function formatRawSingleFileDirectWriteFallbackLog(enabled: boolean): string {
  return `rawSingleFileDirectWriteFallback=${enabled}`
}

export function formatRawSingleFileApplyErrorLog(error: string): string {
  const safe = error.replace(/\s+/g, ' ').slice(0, 400)
  return `rawSingleFileApplyError=${JSON.stringify(safe)}`
}

export function isRawSingleFileApplyFailureReason(reason: string): boolean {
  return reason === FILE_WRITE_FAILED || reason.startsWith(`${FILE_WRITE_FAILED}:`)
}

export interface ApplyRawSingleFileToDiskOpts {
  projectId: string
  sessionId: string
  path: string
  content: string
  objective?: string
  allowDiskApply: boolean
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  summary?: string
  onLog?: (line: string) => void
}

export interface ApplyRawSingleFileToDiskResult {
  ok: boolean
  patch?: AgentPatch
  reason?: string
  applyError?: string
}

function buildRawSingleFilePatch(
  path: string,
  content: string,
  before: string,
  summary: string
): AgentPatch {
  return {
    id: generateId(),
    path,
    action: before.trim() ? 'update' : 'create',
    summary,
    reason: summary,
    kind: 'full_file',
    producedByStrategy: 'full_regeneration',
    content,
    uncertain: false,
    beforeContent: before.trim() ? before : null,
  }
}

async function getFileHandle(
  root: FileSystemDirectoryHandle,
  relativePath: string,
  create: boolean
): Promise<FileSystemFileHandle> {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean)
  let dir = root
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i]!, { create })
  }
  return dir.getFileHandle(parts[parts.length - 1]!, { create })
}

async function writeRawSingleFileViaElectron(
  projectId: string,
  path: string,
  content: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const api = getElectronAPI()
  if (!api?.writeFile) {
    return { ok: false, error: 'Desktop file API unavailable — restart the Electron app.' }
  }
  const { path: repoPath } = await api.getRepoPath(projectId)
  if (!repoPath) {
    return { ok: false, error: 'No project folder on disk — create or link a repository first.' }
  }
  assertPatchSafe(path)
  const write = await api.writeFile(projectId, path, content)
  if (!write.ok) {
    return { ok: false, error: write.error ?? `Failed to write ${path}` }
  }
  return { ok: true }
}

async function writeRawSingleFileViaFileSystem(
  projectId: string,
  path: string,
  content: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const root = await getRepoHandle(projectId)
  if (!root) {
    return { ok: false, error: 'No linked folder — re-select repository folder first.' }
  }
  const permitted = await ensureReadPermission(root)
  if (!permitted) {
    return { ok: false, error: 'Folder permission denied — re-select the project folder.' }
  }
  try {
    assertPatchSafe(path)
    const handle = await getFileHandle(root, path, true)
    const writable = await handle.createWritable()
    await writable.write(content)
    await writable.close()
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg }
  }
}

async function writeRawSingleFileDirect(
  projectId: string,
  path: string,
  content: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isElectronDesktop()) {
    const api = getElectronAPI()
    if (api?.writeFile) {
      return writeRawSingleFileViaElectron(projectId, path, content)
    }
  }
  if (LOCAL_FIRST_ENFORCED) {
    return { ok: false, error: ELECTRON_WRITE_REQUIRED_MESSAGE }
  }
  return writeRawSingleFileViaFileSystem(projectId, path, content)
}

async function refreshAfterRawWrite(projectId: string, path: string): Promise<void> {
  void incrementalReindexFiles(projectId, [path])
  await refreshWorkspaceAfterPatchApply(projectId, [path])
}

/**
 * Apply pre-validated raw single-file content via direct full-file disk write.
 * Does not use bundle apply, patch build strategies, or find/replace.
 */
export async function applyRawSingleFileToDisk(
  opts: ApplyRawSingleFileToDiskOpts
): Promise<ApplyRawSingleFileToDiskResult> {
  const repoPath = useDesktopStore.getState().repoPath
  if (
    opts.objective &&
    isForbiddenBlaiRootAppWrite(repoPath, opts.path, opts.objective)
  ) {
    const blocked =
      'forbidden_blai_root_write: greenfield apps must be written under projects/<app-name>/'
    opts.onLog?.(`rawSingleFileApplyBlocked path=${opts.path} reason=${blocked}`)
    return { ok: false, reason: blocked }
  }
  const path = normalizeRepoPath(opts.path) || opts.path
  opts.onLog?.(formatRawSingleFileApplyStartedLog(path))

  let content = opts.content
  if (isStylesheetPath(path)) {
    const prep = prepareCssContentForApply(content)
    if (!prep.ok) {
      const err = prep.reason ?? 'invalid_css'
      opts.onLog?.(formatRawSingleFileApplySucceededLog(false))
      opts.onLog?.(formatRawSingleFileApplyErrorLog(err))
      return { ok: false, reason: FILE_WRITE_FAILED, applyError: err }
    }
    content = prep.content
  }

  const before = (await loadFileContentFromIndex(opts.projectId, path)) ?? ''
  const summary = opts.summary ?? 'Ollama raw single-file generation'
  const patch = buildRawSingleFilePatch(path, content, before, summary)

  if (!opts.allowDiskApply) {
    opts.onLog?.(formatRawSingleFileApplySucceededLog(true))
    return { ok: true, patch }
  }

  opts.onLog?.(formatRawSingleFileDirectWriteFallbackLog(true))
  const written = await writeRawSingleFileDirect(opts.projectId, path, content)
  if (!written.ok) {
    opts.onLog?.(formatRawSingleFileApplySucceededLog(false))
    opts.onLog?.(formatRawSingleFileApplyErrorLog(written.error))
    return { ok: false, reason: FILE_WRITE_FAILED, applyError: written.error, patch }
  }

  await refreshAfterRawWrite(opts.projectId, path)
  opts.onLog?.(formatRawSingleFileApplySucceededLog(true))
  return { ok: true, patch }
}
