import { useEffect, useRef } from 'react'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useDesktopStore } from '@/store/useDesktopStore'
import { CHILD_PREVIEW_HEALTH_MS } from '@/lib/dev-server-constants'
import { activateProject, syncActiveProjectSnapshot } from '@/lib/active-project'
import type { DevServerStatusPayload } from '@/types/electron'

const WARMING_POLL_MS = 1500

function applyDevServerPayload(payload: DevServerStatusPayload, projectId: string) {
  const store = useDesktopStore.getState()
  const session =
    payload.session?.projectId === projectId
      ? payload.session
      : payload.servers.find((s) => s.projectId === projectId) ?? null

  const status = session
    ? session.previewReachable
      ? 'running'
      : session.status
    : payload.status

  if (store.devServerStatus !== status) {
    store.setDevServerStatus(status)
  }

  if (
    payload.logs.length !== store.devServerLogs.length ||
    payload.logs[payload.logs.length - 1]?.ts !==
      store.devServerLogs[store.devServerLogs.length - 1]?.ts
  ) {
    store.setDevServerLogs(payload.logs)
  }

  const prevSessionUrl = store.devServerSession?.previewUrl ?? null
  store.setDevServerSession(session)

  const reachable = session?.previewReachable ?? false
  const processAlive = session?.processAlive ?? session?.alive ?? false
  const wasReachable = store.previewReachable
  store.setPreviewReachable(reachable)

  const sessionUrl = session?.previewUrl ?? null
  const serverActive = processAlive || session?.status === 'starting' || session?.status === 'running'
  if (sessionUrl && sessionUrl !== store.previewUrl) {
    store.setPreviewUrl(sessionUrl, projectId)
  } else if (serverActive && !sessionUrl && store.previewUrl) {
    store.setPreviewUrl('', projectId)
  } else if (!processAlive && !reachable && !sessionUrl) {
    store.setPreviewUrl('', projectId)
  }

  if (
    store.previewProjectId === projectId &&
    ((sessionUrl && sessionUrl !== prevSessionUrl) || (!wasReachable && reachable))
  ) {
    store.bumpPreviewReload()
  }

  syncActiveProjectSnapshot()
  return { warming: processAlive && !reachable }
}

export function useElectronDesktop(projectId: string | null | undefined) {
  const setRepoPath = useDesktopStore((s) => s.setRepoPath)
  const pollMsRef = useRef(CHILD_PREVIEW_HEALTH_MS)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (!isElectronDesktop() || !projectId) return
    const api = getElectronAPI()
    if (!api) return

    void activateProject(projectId)

    api.getRepoPath(projectId).then(({ path }) => {
      if (path) setRepoPath(path)
    })

    const refresh = () => {
      void api.getDevServerStatus(projectId).then((payload) => {
        const { warming } = applyDevServerPayload(payload, projectId)
        const nextMs = warming ? WARMING_POLL_MS : CHILD_PREVIEW_HEALTH_MS
        if (nextMs !== pollMsRef.current) {
          pollMsRef.current = nextMs
          if (intervalRef.current) clearInterval(intervalRef.current)
          intervalRef.current = setInterval(refresh, nextMs)
        }
      })
    }

    refresh()
    pollMsRef.current = CHILD_PREVIEW_HEALTH_MS
    intervalRef.current = setInterval(refresh, pollMsRef.current)

    const unsubLog = api.onDevServerLog((entry) => {
      if (entry.projectId && entry.projectId !== projectId) return
      useDesktopStore.getState().appendDevLog(entry)
    })

    const unsubStatus = api.onDevServerStatus((payload) => {
      const relevant =
        payload.session?.projectId === projectId ||
        payload.servers.some((s) => s.projectId === projectId)
      if (relevant) applyDevServerPayload(payload, projectId)
    })

    return () => {
      unsubLog()
      unsubStatus()
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [projectId, setRepoPath])
}
