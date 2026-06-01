import { useEffect } from 'react'
import { useDesktopStore } from '@/store/useDesktopStore'

export function useShellShortcuts(enabled = true) {
  useEffect(() => {
    if (!enabled) return

    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey

      if (e.key === 'Escape') {
        useDesktopStore.getState().setRightPanelOpen(false)
        return
      }

      if (!mod) return

      if (e.key === 'b' && !e.shiftKey) {
        e.preventDefault()
        useDesktopStore.getState().toggleRightPanel()
        return
      }

      if (e.key === 'E' && e.shiftKey) {
        e.preventDefault()
        useDesktopStore.getState().openRightPanel('explorer')
        useDesktopStore.getState().setCenterTab('editor')
        return
      }

      if (e.key === 'A' && e.shiftKey) {
        e.preventDefault()
        useDesktopStore.getState().toggleAgentPanel()
      }

      if (e.key === 'j' && !e.shiftKey) {
        e.preventDefault()
        const s = useDesktopStore.getState()
        s.setBottomPanelOpen(!s.bottomPanelOpen)
        s.setBottomTab('terminal')
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
