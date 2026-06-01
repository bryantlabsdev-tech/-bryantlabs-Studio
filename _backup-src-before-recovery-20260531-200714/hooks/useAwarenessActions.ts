import { useCallback } from 'react'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import type { AwarenessAction } from '@/lib/workspace/agent-awareness'
import { beginErrorFixFromLatest } from '@/lib/workspace/error-fix-flow'

/** Wire passive suggestion chips to existing IDE flows. */
export function useAwarenessActions(
  projectId: string | null | undefined
): (action: AwarenessAction) => void {
  return useCallback(
    (action: AwarenessAction) => {
      const desktop = useDesktopStore.getState()
      const awareness = useAwarenessStore.getState()

      switch (action) {
        case 'fix_error': {
          void beginErrorFixFromLatest(projectId ?? null).then((fix) => {
            if (fix?.instruction) {
              awareness.onFixError?.(fix.instruction)
              useAwarenessStore.getState().markErrorFixed()
            }
          })
          desktop.setBottomTab('problems')
          if (!desktop.bottomPanelOpen) desktop.setBottomPanelOpen(true)
          break
        }
        case 'restart_preview': {
          if (!projectId || !isElectronDesktop()) break
          const api = getElectronAPI()
          void api?.restartDevServer(projectId, desktop.devServerCommand)
          desktop.setCenterTab('preview')
          break
        }
        case 'review_patches':
          desktop.setAgentPanelOpen(true)
          awareness.onReviewPatches?.()
          break
        case 'open_problems':
          desktop.setBottomTab('problems')
          desktop.setBottomPanelOpen(true)
          break
        case 'focus_preview':
          desktop.setCenterTab('preview')
          break
      }
    },
    [projectId]
  )
}
