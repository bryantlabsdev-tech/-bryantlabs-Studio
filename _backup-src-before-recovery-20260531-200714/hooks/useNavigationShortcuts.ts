import { useEffect } from 'react'
import { useCommandPaletteStore } from '@/store/useCommandPaletteStore'
import { useQuickOpenStore } from '@/store/useQuickOpenStore'
import { useInlineAiStore } from '@/store/useInlineAiStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useEditorStore } from '@/store/useEditorStore'

/** Global palette shortcuts (capture phase — wins over Monaco default bindings) */
export function useNavigationShortcuts(enabled = true) {
  useEffect(() => {
    if (!enabled) return

    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      if (!mod) return

      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable

      if (e.key === 'k' || e.key === 'K') {
        if (inInput && !useCommandPaletteStore.getState().open) return
        e.preventDefault()
        e.stopPropagation()
        useQuickOpenStore.getState().setOpen(false)
        useCommandPaletteStore.getState().toggle()
        return
      }

      if (e.key === 'p' || e.key === 'P') {
        if (inInput && !useQuickOpenStore.getState().open) return
        e.preventDefault()
        e.stopPropagation()
        useCommandPaletteStore.getState().close()
        useQuickOpenStore.getState().toggle()
        return
      }

      if ((e.key === 'i' || e.key === 'I') && !e.shiftKey) {
        if (inInput && !useInlineAiStore.getState().isOpen) return
        const ed = useInlineAiStore.getState().activeEditor
        if (!ed) return
        e.preventDefault()
        e.stopPropagation()
        useCommandPaletteStore.getState().close()
        useQuickOpenStore.getState().setOpen(false)
        useDesktopStore.getState().setCenterTab('editor')
        const projectId =
          useInlineAiStore.getState().projectId ??
          useEditorStore.getState().sessionProjectId
        useInlineAiStore.getState().openFromEditor(ed, 'edit', projectId)
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [enabled])
}
