import { useEffect } from 'react'
import {
  clampAgentPanelWidth,
  clampBottomPanelHeight,
  clampRightPanelWidth,
} from '@/lib/layout/panel-bounds'
import { useDesktopStore } from '@/store/useDesktopStore'

/** Re-clamp persisted panel sizes when the window is resized. */
export function usePanelBoundsSync() {
  useEffect(() => {
    function sync() {
      const s = useDesktopStore.getState()
      const agentPanelWidth = clampAgentPanelWidth(s.agentPanelWidth)
      const rightPanelWidth = clampRightPanelWidth(s.rightPanelWidth)
      const bottomPanelHeight = clampBottomPanelHeight(s.bottomPanelHeight)
      if (
        agentPanelWidth === s.agentPanelWidth &&
        rightPanelWidth === s.rightPanelWidth &&
        bottomPanelHeight === s.bottomPanelHeight
      ) {
        return
      }
      useDesktopStore.setState({ agentPanelWidth, rightPanelWidth, bottomPanelHeight })
    }
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])
}
