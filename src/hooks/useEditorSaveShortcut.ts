import { useEffect } from 'react'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useToastStore } from '@/store/useToastStore'
import { isElectronDesktop } from '@/lib/platform'
import { saveActiveAction, saveAllAction } from '@/lib/ide/file-actions'

/** Global ⌘S / Ctrl+S while on the editor workspace. */
export function useEditorSaveShortcut(projectId: string | null | undefined, enabled = true) {
  useEffect(() => {
    if (!enabled || !projectId) return

    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return
      const centerTab = useDesktopStore.getState().centerTab
      if (centerTab !== 'editor' && e.shiftKey) return
      if (centerTab !== 'editor' && !e.shiftKey) return

      e.preventDefault()
      if (!isElectronDesktop()) {
        useToastStore.getState().push('Saving requires the desktop app', 'info')
        return
      }
      if (e.shiftKey) {
        saveAllAction()
        return
      }
      saveActiveAction()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [projectId, enabled])
}
