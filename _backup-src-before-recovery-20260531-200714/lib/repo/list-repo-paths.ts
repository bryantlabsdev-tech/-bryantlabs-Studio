import { filterEditablePaths } from '@/lib/agent/safety'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface ListRepoPathsResult {
  ok: boolean
  paths: string[]
  folderName?: string
  error?: string
}

/**
 * List indexed source paths from the linked repo folder on disk (Electron IPC).
 * Returns clear errors instead of throwing when IPC or folder is unavailable.
 */
export async function listRepoPathsFromDisk(
  projectId: string
): Promise<ListRepoPathsResult> {
  if (!isElectronDesktop()) {
    return { ok: false, paths: [], error: 'Disk listing requires the desktop app' }
  }

  const api = getElectronAPI()
  if (!api?.listRepoPaths) {
    return {
      ok: false,
      paths: [],
      error: 'listRepoPaths API unavailable — restart the desktop app',
    }
  }

  try {
    const res = await api.listRepoPaths(projectId)
    if (!res.ok) {
      return {
        ok: false,
        paths: [],
        error: res.error ?? 'Could not list repository paths',
      }
    }
    const paths = filterEditablePaths(
      (res.paths ?? []).map((p) => normalizeRepoPath(p)).filter(Boolean)
    )
    return { ok: true, paths, folderName: res.folderName }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/no handler registered/i.test(msg)) {
      return {
        ok: false,
        paths: [],
        error:
          'repo:list-paths IPC not registered — quit and restart npm run electron:dev',
      }
    }
    return { ok: false, paths: [], error: msg }
  }
}
