import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import { useEditorTabPathsKey } from '@/hooks/useEditorSyncKey'

/** Debounced workspace context sync from IDE + terminal state */
export function useWorkspaceSync(projectId: string | null | undefined) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hydratedProjectRef = useRef<string | null>(null)
  const lastSyncKeyRef = useRef<string | null>(null)
  const lastLogsLenRef = useRef<number>(-1)

  const tabPathsKey = useEditorTabPathsKey()
  const activePath = useEditorStore((s) => s.activePath)
  const devServerLogsLen = useDesktopStore((s) => s.devServerLogs.length)
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const devServerStatus = useDesktopStore((s) => s.devServerStatus)

  useEffect(() => {
    if (!projectId) {
      hydratedProjectRef.current = null
      lastSyncKeyRef.current = null
      lastLogsLenRef.current = -1
      return
    }
    if (hydratedProjectRef.current === projectId) return
    hydratedProjectRef.current = projectId
    lastSyncKeyRef.current = null
    lastLogsLenRef.current = -1
    useWorkspaceStore.getState().hydrate(projectId)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    if (lastLogsLenRef.current === devServerLogsLen) return
    lastLogsLenRef.current = devServerLogsLen
    useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  }, [devServerLogsLen, projectId])

  useEffect(() => {
    if (!projectId) return

    const syncKey = `${projectId}|${tabPathsKey}|${activePath ?? ''}|${previewUrl}|${devServerStatus}`
    if (lastSyncKeyRef.current === syncKey) return
    lastSyncKeyRef.current = syncKey

    if (timerRef.current) clearTimeout(timerRef.current)
    const debounceMs = getActiveTierConfig().workspaceDebounceMs
    timerRef.current = setTimeout(() => {
      void useWorkspaceStore.getState().refreshContext()
    }, debounceMs)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [projectId, tabPathsKey, activePath, previewUrl, devServerStatus])
}
