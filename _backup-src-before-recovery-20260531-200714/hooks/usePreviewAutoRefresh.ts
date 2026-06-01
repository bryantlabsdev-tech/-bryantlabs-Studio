import { useEffect, useRef } from 'react'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import { isFrontendPath } from '@/lib/workspace/agent-awareness'

const DEBOUNCE_MS = 900
const REFRESH_VISIBLE_MS = 2200

/** Auto-refresh child preview when frontend files change in the editor. */
export function usePreviewAutoRefresh(projectId: string | null | undefined): void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastContentRef = useRef<string>('')

  const activePath = useEditorStore((s) => s.activePath)
  const content = useEditorStore((s) => {
    const p = s.activePath
    const t = p ? s.tabs.find((tab) => tab.path === p) : null
    return t?.content ?? ''
  })

  useEffect(() => {
    if (!projectId || !activePath || !isFrontendPath(activePath)) return
    if (content === lastContentRef.current) return
    lastContentRef.current = content

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const desktop = useDesktopStore.getState()
      if (!desktop.previewUrl && !desktop.devServerSession?.previewUrl) return

      useAwarenessStore.getState().setPreviewRefreshing(true)
      desktop.bumpPreviewReload()

      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      hideTimerRef.current = setTimeout(() => {
        useAwarenessStore.getState().setPreviewRefreshing(false)
      }, REFRESH_VISIBLE_MS)
    }, DEBOUNCE_MS)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [projectId, activePath, content])
}
