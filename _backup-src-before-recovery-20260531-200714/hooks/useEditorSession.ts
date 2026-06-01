import { useEffect, useRef } from 'react'
import { useEditorStore } from '@/store/useEditorStore'
import { useEditorTabPathsKey } from '@/hooks/useEditorSyncKey'

/** Restore / persist open editor tabs for the active project. */
export function useEditorSession(projectId: string | null | undefined) {
  const tabPathsKey = useEditorTabPathsKey()
  const activePath = useEditorStore((s) => s.activePath)
  const tabsContentVersion = useEditorStore((s) =>
    s.tabs.map((t) => `${t.path}:${t.content.length}:${t.content === t.savedContent ? 0 : 1}`).join('|')
  )
  const persistTimerRef = useRef<number | null>(null)
  const contentTimerRef = useRef<number | null>(null)
  const hydratedProjectRef = useRef<string | null>(null)
  const lastLayoutKeyRef = useRef<string | null>(null)
  const lastContentKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!projectId) return
    if (hydratedProjectRef.current === projectId) return
    hydratedProjectRef.current = projectId
    void useEditorStore.getState().hydrate(projectId)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    const layoutKey = `${projectId}|${tabPathsKey}|${activePath ?? ''}`
    if (lastLayoutKeyRef.current === layoutKey) return
    lastLayoutKeyRef.current = layoutKey

    if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    persistTimerRef.current = window.setTimeout(() => {
      useEditorStore.getState().persist(projectId)
    }, 400)
    return () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    }
  }, [projectId, tabPathsKey, activePath])

  useEffect(() => {
    if (!projectId) return
    const contentKey = `${projectId}|${tabsContentVersion}`
    if (lastContentKeyRef.current === contentKey) return
    lastContentKeyRef.current = contentKey

    if (contentTimerRef.current) clearTimeout(contentTimerRef.current)
    contentTimerRef.current = window.setTimeout(() => {
      useEditorStore.getState().persist(projectId)
    }, 1200)
    return () => {
      if (contentTimerRef.current) clearTimeout(contentTimerRef.current)
    }
  }, [projectId, tabsContentVersion])
}
