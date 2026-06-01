import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useToastStore } from '@/store/useToastStore'
import { useNewProjectDialogStore } from '@/store/useNewProjectDialogStore'
import { activateProject } from '@/lib/active-project'
import { indexProjectFromElectronDisk } from '@/lib/repo/service'
import { finishLinkedWorkspace } from '@/lib/ide/workspace-setup'
import { invalidateRepoFileIndex } from '@/hooks/useRepoFileIndex'

function ensureActiveProjectId(): string | null {
  const app = useAppStore.getState()
  if (app.activeProjectId) return app.activeProjectId
  const first = app.projects[0]?.id
  if (first) {
    app.setActiveProject(first)
    return first
  }
  return null
}

/** Relative path from repo root, or null if outside repo */
export function pathRelativeToRepo(repoRoot: string, absolutePath: string): string | null {
  const normRoot = repoRoot.replace(/\\/g, '/').replace(/\/$/, '')
  const normFile = absolutePath.replace(/\\/g, '/')
  if (!normFile.startsWith(normRoot + '/') && normFile !== normRoot) return null
  const rel = normFile.slice(normRoot.length).replace(/^\//, '')
  if (rel.includes('..')) return null
  return rel
}

function parentDir(absolutePath: string): string {
  const norm = absolutePath.replace(/\\/g, '/')
  const idx = norm.lastIndexOf('/')
  return idx > 0 ? norm.slice(0, idx) : norm
}

export function newProjectAction(): void {
  if (!isElectronDesktop()) {
    useToastStore.getState().push('New Project requires the desktop app', 'info')
    return
  }
  useNewProjectDialogStore.getState().openDialog()
}

/** Open folder — native picker, rescan, recent list, workspace sync. */
export async function openFolderAction(): Promise<void> {
  if (!isElectronDesktop()) {
    useToastStore.getState().push('Open Folder requires the desktop app', 'info')
    return
  }

  let projectId = ensureActiveProjectId()
  if (!projectId) {
    const created = await useAppStore.getState().createProject({
      name: 'Workspace',
      purpose: 'Linked folder project',
      techStack: 'Local',
      commonCommands: '',
    })
    projectId = created.id
    useAppStore.getState().setActiveProject(projectId)
  }

  const api = getElectronAPI()
  if (!api) return

  const res = await api.selectRepoFolder(projectId)
  if (!res.ok || !res.path) return

  const folderPath = res.path
  const folderName = res.name ?? folderPath.split(/[/\\]/).filter(Boolean).pop() ?? 'project'

  useAppStore.setState({ repoScanCount: 0, activeProjectId: projectId })
  useDesktopStore.getState().setPreviewUrl('', projectId)
  useDesktopStore.getState().setRepoPath(folderPath)

  try {
    const meta = await indexProjectFromElectronDisk(projectId, folderPath, (n) => {
      useAppStore.setState({ repoScanCount: n })
    })
    useAppStore.setState((s) => ({
      repoMetaByProject: { ...s.repoMetaByProject, [projectId!]: meta },
      repoScanCount: null,
    }))
    invalidateRepoFileIndex(projectId)
    await finishLinkedWorkspace({
      projectId: projectId!,
      folderPath,
      folderName,
      openEntryFile: false,
    })
    useToastStore.getState().push(`Opened ${folderName}`, 'success')
  } catch (e) {
    useAppStore.setState({ repoScanCount: null })
    useToastStore.getState().push(
      e instanceof Error ? e.message : 'Failed to index folder',
      'error'
    )
  }
}

/** Open a file via native picker into Monaco. */
export async function openFileAction(): Promise<void> {
  if (!isElectronDesktop()) {
    useToastStore.getState().push('Open File requires the desktop app', 'info')
    return
  }

  const api = getElectronAPI()
  if (!api?.openFileDialog) return

  const projectId = useAppStore.getState().activeProjectId
  const repoPath = useDesktopStore.getState().repoPath

  const res = await api.openFileDialog({
    projectId: projectId ?? undefined,
    defaultPath: repoPath ?? undefined,
  })
  if (!res.ok || !res.path) return

  const absolutePath = res.path

  if (projectId && repoPath) {
    const rel = pathRelativeToRepo(repoPath, absolutePath)
    if (rel) {
      try {
        await useEditorStore.getState().openFile(projectId, rel)
        useToastStore.getState().push(`Opened ${rel}`, 'success')
        return
      } catch (e) {
        useToastStore.getState().push(
          e instanceof Error ? e.message : 'Failed to open file',
          'error'
        )
        return
      }
    }

    const parent = parentDir(absolutePath)
    const switchRepo = window.confirm(
      `This file is outside the open folder.\n\nOpen "${parent.split('/').pop() ?? parent}" as the project folder?\n\nCancel opens the file read-only.`
    )
    if (switchRepo) {
      await openRecentFolderAction({ path: parent, projectId })
      const relAfter = pathRelativeToRepo(parent, absolutePath)
      if (relAfter) {
        await useEditorStore.getState().openFile(projectId, relAfter)
        useToastStore.getState().push(`Opened ${relAfter}`, 'success')
      }
      return
    }
  }

  try {
    await useEditorStore.getState().openAbsoluteFile(absolutePath, { readOnly: true })
    useToastStore.getState().push(`Opened read-only: ${res.name ?? absolutePath}`, 'info')
  } catch (e) {
    useToastStore.getState().push(
      e instanceof Error ? e.message : 'Failed to open file',
      'error'
    )
  }
}

/** Activate a recent repo folder and rescan. */
export async function openRecentFolderAction(opts: {
  path: string
  projectId?: string | null
}): Promise<void> {
  if (!isElectronDesktop()) return

  const api = getElectronAPI()
  if (!api) return

  let projectId = opts.projectId ?? useAppStore.getState().activeProjectId
  if (!projectId) projectId = ensureActiveProjectId()
  if (!projectId) return

  const folderPath = opts.path
  if (!folderPath) return

  const folderName = folderPath.split(/[/\\]/).filter(Boolean).pop() ?? 'project'

  await api.setRepoPath(projectId, folderPath)
  useAppStore.setState({ activeProjectId: projectId, repoScanCount: 0 })
  useDesktopStore.getState().setPreviewUrl('', projectId)
  useDesktopStore.getState().setRepoPath(folderPath)

  try {
    const meta = await indexProjectFromElectronDisk(projectId, folderPath, (n) => {
      useAppStore.setState({ repoScanCount: n })
    })
    useAppStore.setState((s) => ({
      repoMetaByProject: { ...s.repoMetaByProject, [projectId!]: meta },
      repoScanCount: null,
    }))
    invalidateRepoFileIndex(projectId)
    await finishLinkedWorkspace({
      projectId: projectId!,
      folderPath,
      folderName,
      openEntryFile: false,
    })
    useToastStore.getState().push(`Opened ${folderName}`, 'success')
  } catch (e) {
    useAppStore.setState({ repoScanCount: null })
    useToastStore.getState().push(
      e instanceof Error ? e.message : 'Failed to open recent folder',
      'error'
    )
  }
}

/** Close active folder — confirm unsaved edits; optional dev server stop. */
export async function closeFolderAction(): Promise<void> {
  const projectId = useAppStore.getState().activeProjectId
  const repoPath = useDesktopStore.getState().repoPath
  if (!projectId || !repoPath) {
    useToastStore.getState().push('No folder is open', 'info')
    return
  }

  if (useEditorStore.getState().hasDirtyTabs()) {
    const ok = window.confirm(
      'You have unsaved changes. Close folder anyway?\n\nUnsaved edits in open tabs will remain until you close those tabs.'
    )
    if (!ok) return
  }

  const desktop = useDesktopStore.getState()
  const session = desktop.devServerSession
  const processAlive = session?.processAlive ?? session?.alive ?? false

  if (processAlive && isElectronDesktop()) {
    const ok = window.confirm(
      'Stop the dev server and close this folder?\n\nYour files on disk are not deleted.'
    )
    if (!ok) return
    await getElectronAPI()?.stopDevServer(projectId)
    desktop.setDevServerStatus('stopped')
    desktop.setDevServerSession(null)
  }

  if (isElectronDesktop()) {
    await getElectronAPI()?.clearRepoPath(projectId)
  }

  desktop.setRepoPath(null)
  desktop.setPreviewUrl('', projectId)
  desktop.setPreviewProjectId(null)
  desktop.setDevServerLogs([])

  useEditorStore.getState().resetSession()
  await activateProject(projectId)

  useToastStore.getState().push('Folder closed', 'info')
}

export async function saveActiveAction(): Promise<void> {
  const projectId = useAppStore.getState().activeProjectId
  const tab = useEditorStore.getState().getActiveTab()
  if (!tab) {
    useToastStore.getState().push('No file open', 'info')
    return
  }
  if (tab.readOnly) {
    useToastStore.getState().push('File is read-only — use Save As', 'info')
    return
  }
  useDesktopStore.getState().setCenterTab('editor')
  const ok = await useEditorStore.getState().saveActive(projectId ?? 'standalone')
  if (ok) useToastStore.getState().push('Saved', 'success')
  else useToastStore.getState().push('Save failed', 'error')
}

export async function saveAllAction(): Promise<void> {
  const projectId = useAppStore.getState().activeProjectId
  if (!projectId) {
    useToastStore.getState().push('No project active', 'info')
    return
  }
  const dirty = useEditorStore.getState().tabs.filter((t) => t.content !== t.savedContent && !t.readOnly)
  if (!dirty.length) {
    useToastStore.getState().push('No unsaved changes', 'info')
    return
  }
  useDesktopStore.getState().setCenterTab('editor')
  const n = await useEditorStore.getState().saveAll(projectId)
  if (n > 0) useToastStore.getState().push(`Saved ${n} file${n === 1 ? '' : 's'}`, 'success')
  else useToastStore.getState().push('No unsaved changes', 'info')
}

export async function saveAsAction(): Promise<void> {
  if (!isElectronDesktop()) {
    useToastStore.getState().push('Save As requires the desktop app', 'info')
    return
  }

  const api = getElectronAPI()
  if (!api?.saveFileDialog) return

  const projectId = useAppStore.getState().activeProjectId
  const repoPath = useDesktopStore.getState().repoPath
  const tab = useEditorStore.getState().getActiveTab()
  if (!tab) {
    useToastStore.getState().push('No file open', 'info')
    return
  }

  const suggested =
    tab.absolutePath ??
    (repoPath && projectId && !tab.absolutePath
      ? `${repoPath.replace(/\/$/, '')}/${tab.path}`
      : tab.path)

  const res = await api.saveFileDialog({
    projectId: projectId ?? undefined,
    defaultPath: suggested,
    title: 'Save As',
  })
  if (!res.ok || !res.path) return

  const write = await api.writeAbsoluteFile(res.path, tab.content)
  if (!write.ok) {
    useToastStore.getState().push(write.error ?? 'Save As failed', 'error')
    return
  }

  if (projectId && repoPath) {
    const rel = pathRelativeToRepo(repoPath, res.path)
    if (rel) {
      const { tabs, activePath } = useEditorStore.getState()
      const oldPath = tab.path
      useEditorStore.setState({
        tabs: tabs.map((t) =>
          t.path === oldPath
            ? {
                ...t,
                path: rel,
                absolutePath: undefined,
                readOnly: false,
                savedContent: t.content,
              }
            : t
        ),
        activePath: activePath === oldPath ? rel : activePath,
      })
      useToastStore.getState().push(`Saved as ${rel}`, 'success')
      return
    }
  }

  useEditorStore.setState((s) => ({
    tabs: s.tabs.map((t) =>
      t.path === tab.path
        ? {
            ...t,
            absolutePath: res.path!,
            savedContent: t.content,
            readOnly: false,
          }
        : t
    ),
  }))
  useToastStore.getState().push(`Saved as ${res.name ?? res.path}`, 'success')
}

export type AppMenuActionId =
  | 'new-project'
  | 'open-folder'
  | 'open-file'
  | 'open-recent'
  | 'close-folder'
  | 'save'
  | 'save-as'
  | 'save-all'

export async function handleAppMenuAction(
  action: AppMenuActionId,
  payload?: unknown
): Promise<void> {
  switch (action) {
    case 'new-project':
      newProjectAction()
      break
    case 'open-folder':
      await openFolderAction()
      break
    case 'open-file':
      await openFileAction()
      break
    case 'open-recent': {
      const p = payload as { path?: string; projectId?: string | null } | undefined
      if (p?.path) await openRecentFolderAction({ path: p.path, projectId: p.projectId })
      break
    }
    case 'close-folder':
      await closeFolderAction()
      break
    case 'save':
      await saveActiveAction()
      break
    case 'save-as':
      await saveAsAction()
      break
    case 'save-all':
      await saveAllAction()
      break
    default:
      break
  }
}
