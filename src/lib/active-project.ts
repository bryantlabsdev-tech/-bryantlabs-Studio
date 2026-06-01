import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useActiveProjectStore, type ActiveProject } from '@/store/useActiveProjectStore'
import { onActiveProjectChanged } from '@/lib/agent/agent-run-reset'

export const LAST_ACTIVE_PROJECT_KEY = 'bl-last-active-project-id'

/** Sync snapshot from app + desktop stores (call after status/repo updates). */
export function syncActiveProjectSnapshot(): void {
  const app = useAppStore.getState()
  const desktop = useDesktopStore.getState()
  const id = app.activeProjectId
  if (!id) {
    useActiveProjectStore.getState().setProject(null)
    return
  }

  const profile = app.projects.find((p) => p.id === id)
  const session =
    desktop.devServerSession?.projectId === id ? desktop.devServerSession : null
  const runtimeUrl = session?.previewUrl ?? null

  const snapshot: ActiveProject = {
    id,
    name: profile?.name ?? 'Project',
    rootPath: desktop.repoPath,
    previewUrl: runtimeUrl || (desktop.previewReachable ? desktop.previewUrl : null) || null,
    devServerStatus: session?.status ?? desktop.devServerStatus,
    devServerPort: session?.port ?? null,
  }

  useActiveProjectStore.getState().setProject(snapshot)
}

/**
 * Single entry point when the user switches or links a project.
 * Keeps repo path, workspace, editor, and preview scoped to one project.
 */
export async function activateProject(projectId: string | null): Promise<void> {
  const previousProjectId = useAppStore.getState().activeProjectId
  useAppStore.getState().setActiveProjectIdOnly(projectId)
  onActiveProjectChanged(previousProjectId, projectId)

  if (!projectId) {
    useDesktopStore.getState().setRepoPath(null)
    useDesktopStore.getState().setPreviewProjectId(null)
    useWorkspaceStore.setState({
    projectId: null,
    diagnostics: [],
    pendingDiagnosticFix: null,
  })
    useEditorStore.getState().resetSession()
    useActiveProjectStore.getState().setProject(null)
    return
  }

  try {
    localStorage.setItem(LAST_ACTIVE_PROJECT_KEY, projectId)
  } catch {
    /* ignore */
  }

  useDesktopStore.getState().setPreviewProjectId(projectId)

  if (isElectronDesktop()) {
    const api = getElectronAPI()
    if (api) {
      const { path } = await api.getRepoPath(projectId)
      useDesktopStore.getState().setRepoPath(path ?? null)
    }
  }

  await useWorkspaceStore.getState().hydrate(projectId)
  await useEditorStore.getState().hydrate(projectId)
  syncActiveProjectSnapshot()
}
