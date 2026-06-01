import { useEffect, useRef } from 'react'
import { useSymbolStore } from '@/store/useSymbolStore'
import { useEditorTabPathsKey } from '@/hooks/useEditorSyncKey'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

/** Background semantic index — debounced on tab path changes (not every keystroke). */
export function useSymbolIndex(projectId: string | null | undefined) {
  const tabPathsKey = useEditorTabPathsKey()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const builtProjectRef = useRef<string | null>(null)
  const lastPathsKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!projectId) return
    if (builtProjectRef.current === projectId) return
    builtProjectRef.current = projectId
    const tier = getActiveTierConfig()
    if (tier.autoSymbolIndex || tier.includeSemanticGraph) {
      void useSymbolStore.getState().buildIndex(projectId, tier.autoSymbolIndex)
    }
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    if (lastPathsKeyRef.current === tabPathsKey) return
    lastPathsKeyRef.current = tabPathsKey

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      useSymbolStore.getState().syncEditor(projectId)
    }, 800)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [projectId, tabPathsKey])
}
