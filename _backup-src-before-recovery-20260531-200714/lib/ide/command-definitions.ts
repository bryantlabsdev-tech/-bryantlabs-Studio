import { useDesktopStore } from '@/store/useDesktopStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useInlineAiStore } from '@/store/useInlineAiStore'
import { useQuickOpenStore } from '@/store/useQuickOpenStore'
import { useCommandPaletteStore } from '@/store/useCommandPaletteStore'
import { useNavigationCommandsStore } from '@/store/useNavigationCommandsStore'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { recordRecentCommand } from '@/lib/ide/recent-navigation'
import { useSymbolStore } from '@/store/useSymbolStore'
import { useToastStore } from '@/store/useToastStore'
import { useAppStore } from '@/store/useAppStore'
import { beginErrorFixFromLatest } from '@/lib/workspace/error-fix-flow'
import {
  openFolderAction,
  openFileAction,
  openRecentFolderAction,
  closeFolderAction,
  saveActiveAction,
  saveAllAction,
  saveAsAction,
  newProjectAction,
} from '@/lib/ide/file-actions'
import { getRecentFolders } from '@/lib/ide/recent-folders'

export interface PaletteCommand {
  id: string
  label: string
  group: string
  keywords?: string
  disabled?: boolean
  disabledReason?: string
  run: () => void | Promise<void>
}

export function buildPaletteCommands(
  projectId: string | null,
  options?: {
    onAskAboutFile?: (path: string) => void | Promise<void>
    onRescan?: () => void | Promise<void>
  }
): PaletteCommand[] {
  const electron = isElectronDesktop()
  const nav = useNavigationCommandsStore.getState().handlers
  const toast = useToastStore.getState().push

  const items: PaletteCommand[] = [
    {
      id: 'file-open-folder',
      label: 'Open Folder',
      group: 'File',
      keywords: 'repository repo link scan index',
      disabled: !electron,
      disabledReason: electron ? undefined : 'Requires desktop app',
      run: () => {
        useCommandPaletteStore.getState().close()
        void openFolderAction()
      },
    },
    {
      id: 'file-open-file',
      label: 'Open File',
      group: 'File',
      keywords: 'native picker monaco editor',
      disabled: !electron,
      run: () => {
        useCommandPaletteStore.getState().close()
        void openFileAction()
      },
    },
    {
      id: 'file-close-folder',
      label: 'Close Folder',
      group: 'File',
      keywords: 'unlink repo workspace',
      disabled: !electron || !projectId,
      run: () => {
        useCommandPaletteStore.getState().close()
        void closeFolderAction()
      },
    },
    {
      id: 'open-file',
      label: 'Quick open file',
      group: 'File',
      keywords: 'quick open file search',
      run: () => {
        useCommandPaletteStore.getState().close()
        useQuickOpenStore.getState().setOpen(true)
      },
    },
    {
      id: 'new-project',
      label: 'New project',
      group: 'Project',
      keywords: 'create scaffold greenfield vite next electron from scratch',
      disabled: !electron,
      disabledReason: electron ? undefined : 'Requires BryantLabs Agent desktop app',
      run: () => {
        useCommandPaletteStore.getState().close()
        newProjectAction()
      },
    },
    {
      id: 'ask-ai',
      label: 'Ask AI',
      group: 'AI',
      keywords: 'agent chat assistant',
      run: () => {
        useDesktopStore.getState().setAgentPanelOpen(true)
        nav.focusAgentTask?.()
      },
    },
    {
      id: 'explain-file',
      label: 'Explain current file',
      group: 'AI',
      keywords: 'explain documentation',
      run: () => {
        const path = useEditorStore.getState().activePath
        if (!path) {
          toast('Open a file in the editor first', 'info')
          return
        }
        if (options?.onAskAboutFile) {
          void options.onAskAboutFile(path)
        } else {
          useDesktopStore.getState().setAgentPanelOpen(true)
          nav.focusAgentTask?.(`Explain ${path}`)
        }
      },
    },
    {
      id: 'refactor-selection',
      label: 'Refactor selection',
      group: 'AI',
      keywords: 'inline refactor selection',
      run: () => useInlineAiStore.getState().triggerInlineMode('refactor'),
    },
    {
      id: 'inline-optimize',
      label: 'Optimize selection',
      group: 'AI',
      run: () => useInlineAiStore.getState().triggerInlineMode('optimize'),
    },
    {
      id: 'inline-tests',
      label: 'Generate tests for selection',
      group: 'AI',
      run: () => useInlineAiStore.getState().triggerInlineMode('tests'),
    },
    {
      id: 'fix-latest-error',
      label: 'Fix latest error',
      group: 'AI',
      keywords: 'diagnostic terminal error fix',
      run: () => {
        void (async () => {
          const projectId = useAppStore.getState().activeProjectId
          const fix = await beginErrorFixFromLatest(projectId)
          if (!fix) {
            toast('No errors in dev logs', 'info')
            return
          }
          useDesktopStore.getState().setAgentPanelOpen(true)
          nav.focusAgentTask?.(fix.instruction)
        })()
      },
    },
    {
      id: 'generate-patch',
      label: 'Generate patch',
      group: 'AI',
      keywords: 'agent patch edit code',
      run: () => {
        useDesktopStore.getState().setAgentPanelOpen(true)
        if (nav.startGeneratePatch) nav.startGeneratePatch()
        else nav.focusAgentTask?.('Generate a minimal patch for: ')
      },
    },
    {
      id: 'toggle-terminal',
      label: 'Toggle terminal',
      group: 'View',
      keywords: 'bottom panel terminal',
      run: () => {
        const s = useDesktopStore.getState()
        s.setBottomPanelOpen(!s.bottomPanelOpen)
        s.setBottomTab('terminal')
      },
    },
    {
      id: 'toggle-explorer',
      label: 'Toggle explorer',
      group: 'View',
      keywords: 'sidebar files tree',
      run: () => {
        const s = useDesktopStore.getState()
        if (s.rightPanelOpen && s.rightPanelTab === 'explorer') {
          s.setRightPanelOpen(false)
        } else {
          s.openRightPanel('explorer')
          s.setCenterTab('editor')
        }
      },
    },
    {
      id: 'toggle-preview',
      label: 'Toggle preview',
      group: 'View',
      keywords: 'browser preview dev',
      run: () => {
        const s = useDesktopStore.getState()
        const onPreview = s.centerTab === 'preview'
        s.setCenterTab(onPreview ? 'editor' : 'preview')
      },
    },
    {
      id: 'open-settings',
      label: 'Open settings',
      group: 'Navigation',
      run: () => useDesktopStore.getState().setCenterTab('settings'),
    },
    {
      id: 'search-symbols',
      label: 'Search symbols',
      group: 'Navigation',
      keywords: 'outline definitions',
      run: () => {
        useDesktopStore.getState().openRightPanel('symbols')
        useDesktopStore.getState().setCenterTab('editor')
      },
    },
    {
      id: 'go-to-line',
      label: 'Go to line',
      group: 'Editor',
      keywords: 'line number jump',
      run: () => useCommandPaletteStore.getState().setMode('go-to-line'),
    },
    {
      id: 'tab-agent',
      label: 'Focus agent panel',
      group: 'Navigation',
      run: () => useDesktopStore.getState().setAgentPanelOpen(true),
    },
    {
      id: 'tab-editor',
      label: 'Open Editor tab',
      group: 'Navigation',
      run: () => useDesktopStore.getState().setCenterTab('editor'),
    },
    {
      id: 'drawer-toggle',
      label: 'Toggle right panel',
      group: 'View',
      run: () => useDesktopStore.getState().toggleRightPanel(),
    },
    {
      id: 'save',
      label: 'Save',
      group: 'File',
      keywords: 'save file cmd s',
      disabled: !electron,
      run: () => {
        useCommandPaletteStore.getState().close()
        void saveActiveAction()
      },
    },
    {
      id: 'save-all',
      label: 'Save All',
      group: 'File',
      keywords: 'save all tabs dirty',
      disabled: !electron || !projectId,
      run: () => {
        useCommandPaletteStore.getState().close()
        void saveAllAction()
      },
    },
    {
      id: 'save-as',
      label: 'Save As…',
      group: 'File',
      keywords: 'save as export copy',
      disabled: !electron,
      run: () => {
        useCommandPaletteStore.getState().close()
        void saveAsAction()
      },
    },
    {
      id: 'rebuild-semantic',
      label: 'Rebuild semantic index',
      group: 'Semantic',
      disabled: !projectId,
      run: async () => {
        if (!projectId) return
        await useSymbolStore.getState().buildIndex(projectId, true)
        toast('Semantic index rebuilt', 'success')
      },
    },
  ]

  if (electron) {
    items.push(
      {
        id: 'restart-dev-server',
        label: 'Restart dev server',
        group: 'Dev server',
        disabled: !projectId,
        disabledReason: !projectId ? 'Select a project' : undefined,
        run: async () => {
          if (!projectId) return
          const cmd = useDesktopStore.getState().devServerCommand
          await getElectronAPI()?.restartDevServer(projectId, cmd)
          toast('Dev server restarting…', 'info')
        },
      },
      {
        id: 'dev-start',
        label: 'Start dev server',
        group: 'Dev server',
        disabled: !projectId,
        run: async () => {
          if (!projectId) return
          const cmd = useDesktopStore.getState().devServerCommand
          await getElectronAPI()?.startDevServer(projectId, cmd)
        },
      },
      {
        id: 'dev-stop',
        label: 'Stop dev server',
        group: 'Dev server',
        run: async () => {
          if (!projectId) return
          await getElectronAPI()?.stopDevServer(projectId)
        },
      }
    )
  } else {
    items.push({
      id: 'restart-dev-server',
      label: 'Restart dev server',
      group: 'Dev server',
      disabled: true,
      disabledReason: 'Desktop app only',
      run: () => {},
    })
  }

  if (nav.startNewAgentTask) {
    items.push({
      id: 'new-task',
      label: 'New agent task',
      group: 'Agent',
      run: () => {
        nav.startNewAgentTask?.()
        useDesktopStore.getState().setAgentPanelOpen(true)
      },
    })
  }

  if (options?.onRescan) {
    items.push({
      id: 'rescan',
      label: 'Rescan repository',
      group: 'Repository',
      disabled: !projectId,
      run: options.onRescan,
    })
  }

  return items
}

/** Recent folder entries for palette (loaded when palette opens). */
export async function buildRecentFolderCommands(): Promise<PaletteCommand[]> {
  if (!isElectronDesktop()) return []
  const recents = await getRecentFolders()
  return recents.map((r, i) => ({
    id: `file-recent-${i}-${r.path}`,
    label: `Open Recent: ${r.name}`,
    group: 'File',
    keywords: `recent ${r.path}`,
    run: () => {
      useCommandPaletteStore.getState().close()
      void openRecentFolderAction({ path: r.path, projectId: r.projectId })
    },
  }))
}

export function runPaletteCommand(cmd: PaletteCommand) {
  if (cmd.disabled) return
  recordRecentCommand(cmd.id)
  void cmd.run()
}
