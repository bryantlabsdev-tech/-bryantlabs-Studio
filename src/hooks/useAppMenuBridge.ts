import { useEffect } from 'react'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { handleAppMenuAction, type AppMenuActionId } from '@/lib/ide/file-actions'
import { refreshNativeRecentMenu } from '@/lib/ide/recent-folders'

/** Wire macOS File menu + IPC actions to renderer handlers. */
export function useAppMenuBridge(enabled = true) {
  useEffect(() => {
    if (!enabled || !isElectronDesktop()) return
    const api = getElectronAPI()
    if (!api?.onAppMenuAction) return

    refreshNativeRecentMenu()

    const unsub = api.onAppMenuAction((payload) => {
      const action = payload?.action as AppMenuActionId | undefined
      if (!action) return
      void handleAppMenuAction(action, payload.payload)
    })

    return unsub
  }, [enabled])
}
