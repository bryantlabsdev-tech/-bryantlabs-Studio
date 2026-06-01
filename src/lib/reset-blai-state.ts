import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useComposerStore } from '@/store/useComposerStore'
import { useAgentStore } from '@/store/useAgentStore'
import { useActiveProjectStore } from '@/store/useActiveProjectStore'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'

const STORAGE_PREFIXES = ['bl-agent-', 'bl-last-active-project-id']

/** Clear BLAI UI/session state without deleting user project files on disk. */
export async function resetBlaiState(projectId?: string | null): Promise<void> {
  const pid = projectId ?? useAppStore.getState().activeProjectId

  useComposerStore.getState().reset()

  const agent = useAgentStore.getState()
  if (agent.session) {
    await agent.updateSession({ ...agent.session, patches: [], plan: null })
  }
  useAgentStore.getState().reset()

  useWorkspaceStore.setState({
    projectId: null,
    diagnostics: [],
    pendingDiagnosticFix: null,
    contextMarkdown: '',
    relatedFiles: [],
  })
  useEditorStore.getState().resetSession()

  useDesktopStore.getState().setPreviewUrl('', pid ?? undefined)
  useDesktopStore.getState().setPreviewReachable(false)
  useDesktopStore.getState().setDevServerSession(null)
  useDesktopStore.getState().setDevServerStatus('stopped')
  useDesktopStore.getState().setDevServerLogs([])

  useActiveProjectStore.getState().setProject(null)

  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (!key) continue
      if (STORAGE_PREFIXES.some((p) => key.startsWith(p) || key === p)) {
        localStorage.removeItem(key)
      }
    }
  } catch {
    /* ignore */
  }

  if (isElectronDesktop() && pid) {
    const api = getElectronAPI()
    try {
      await api?.stopDevServer(pid)
    } catch {
      /* ignore */
    }
  }
}
