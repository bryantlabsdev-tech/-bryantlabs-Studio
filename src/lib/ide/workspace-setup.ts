import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { activateProject } from '@/lib/active-project'
import { addRecentFolder, refreshNativeRecentMenu } from '@/lib/ide/recent-folders'
import type { ProjectTemplateId } from '@/lib/project-creator/types'

const ENTRY_CANDIDATES = ['src/App.tsx', 'src/App.jsx', 'src/main.tsx', 'src/main.jsx']

export async function openDefaultEntryFile(
  projectId: string,
  template?: ProjectTemplateId
): Promise<void> {
  const candidates =
    template === 'react-vite-js'
      ? ['src/App.jsx', 'src/main.jsx', ...ENTRY_CANDIDATES]
      : template === 'blank'
        ? []
        : ENTRY_CANDIDATES

  for (const path of candidates) {
    try {
      await useEditorStore.getState().openFile(projectId, path)
      return
    } catch {
      /* try next */
    }
  }
}

/** After linking or creating a project folder — explorer, terminal cwd, optional entry file. */
export async function finishLinkedWorkspace(opts: {
  projectId: string
  folderPath: string
  folderName?: string
  template?: ProjectTemplateId
  openEntryFile?: boolean
}): Promise<void> {
  const { projectId, folderPath, template } = opts
  const folderName =
    opts.folderName ?? folderPath.split(/[/\\]/).filter(Boolean).pop() ?? 'project'

  await addRecentFolder({ path: folderPath, name: folderName, projectId })
  refreshNativeRecentMenu()
  await activateProject(projectId)

  useDesktopStore.getState().setRepoPath(folderPath)
  useDesktopStore.getState().openRightPanel('explorer')
  useDesktopStore.getState().setCenterTab('editor')

  if (opts.openEntryFile !== false && template !== 'blank') {
    await openDefaultEntryFile(projectId, template)
  }
}
