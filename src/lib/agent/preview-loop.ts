import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useDesktopStore } from '@/store/useDesktopStore'
import { syncActiveProjectSnapshot } from '@/lib/active-project'

const POLL_MS = 1500
const MAX_POLLS = 24

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export interface PreviewLoopResult {
  ok: boolean
  url: string | null
  message: string
}

/**
 * Ensure dev server is running and preview URL is reachable (parses Vite Local: from logs).
 */
export async function ensureDevServerAndPreview(
  projectId: string,
  onStatus?: (message: string) => void,
  opts?: { cwd?: string }
): Promise<PreviewLoopResult> {
  if (!isElectronDesktop()) {
    return { ok: false, url: null, message: 'Preview requires desktop app' }
  }

  const api = getElectronAPI()
  if (!api) {
    return { ok: false, url: null, message: 'Electron API unavailable' }
  }

  let status = await api.getDevServerStatus(projectId)
  const alive = status.session?.processAlive ?? false
  const hasUrl = !!status.session?.previewUrl

  if (!alive) {
    const cmd = useDesktopStore.getState().devServerCommand.trim() || 'npm run dev'
    onStatus?.(`Starting dev server: ${cmd}`)
    const start = await api.startDevServer(projectId, cmd, { cwd: opts?.cwd })
    if (!start.ok) {
      return {
        ok: false,
        url: null,
        message: start.error ?? 'Failed to start dev server',
      }
    }
  } else if (hasUrl && status.session?.previewReachable) {
    const url = status.session.previewUrl!
    useDesktopStore.getState().setPreviewUrl(url, projectId)
    useDesktopStore.getState().setPreviewReachable(true)
    useDesktopStore.getState().bumpPreviewReload()
    syncActiveProjectSnapshot()
    return { ok: true, url, message: 'Preview online' }
  }

  onStatus?.('Waiting for Vite dev server URL…')

  for (let i = 0; i < MAX_POLLS; i++) {
    await sleep(POLL_MS)
    status = await api.getDevServerStatus(projectId)
    const session = status.session
    if (session?.previewUrl) {
      useDesktopStore.getState().setDevServerSession(session)
      useDesktopStore.getState().setPreviewUrl(session.previewUrl, projectId)
    }
    if (session?.previewReachable && session.previewUrl) {
      useDesktopStore.getState().setPreviewReachable(true)
      useDesktopStore.getState().bumpPreviewReload()
      useDesktopStore.getState().setCenterTab('preview')
      syncActiveProjectSnapshot()
      onStatus?.(`Preview ready: ${session.previewUrl}`)
      return { ok: true, url: session.previewUrl, message: 'Preview online' }
    }
  }

  const lastUrl = status.session?.previewUrl ?? null
  return {
    ok: false,
    url: lastUrl,
    message: lastUrl
      ? `Dev server started at ${lastUrl} but not reachable yet`
      : 'Timed out waiting for dev server URL',
  }
}

export function bumpPreviewAfterEdits(projectId: string): void {
  const store = useDesktopStore.getState()
  store.bumpPreviewReload()
  syncActiveProjectSnapshot()
  const url = store.devServerSession?.previewUrl ?? store.previewUrl
  if (url) {
    store.setPreviewUrl(url, projectId)
    store.setPreviewReachable(true)
  }
}

/** Dev server process died — restart once if safe. */
export async function restartDevServerIfCrashed(
  projectId: string,
  onStatus?: (message: string) => void,
  opts?: { cwd?: string }
): Promise<boolean> {
  if (!isElectronDesktop()) return false
  const api = getElectronAPI()
  if (!api) return false

  const status = await api.getDevServerStatus(projectId)
  const session = status.session
  const hadUrl = !!session?.previewUrl
  const alive = session?.processAlive ?? false

  if (alive) return false
  if (!hadUrl && status.status === 'stopped') return false

  onStatus?.('Dev server stopped — restarting…')
  const cmd = useDesktopStore.getState().devServerCommand.trim() || 'npm run dev'
  const start = await api.startDevServer(projectId, cmd, { cwd: opts?.cwd })
  if (!start.ok) return false

  const result = await ensureDevServerAndPreview(projectId, onStatus, opts)
  return result.ok
}
