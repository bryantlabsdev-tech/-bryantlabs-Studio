import type {
  NewProjectInput,
  NewProjectPlan,
  CreateProjectResult,
  ProjectTemplateId,
} from '@/lib/project-creator/types'
import { buildTemplateFiles, PROJECT_TEMPLATES } from '@/lib/project-creator/templates'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { indexProjectFromElectronDisk } from '@/lib/repo/service'
import type { RepoMeta } from '@/types/repo'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { invalidateRepoFileIndex } from '@/hooks/useRepoFileIndex'
import { friendlyToolError } from '@/lib/system-tools'
import {
  sanitizeProjectFolderName as sanitizeFolderSlug,
  validateProjectAbsolutePath,
  validateProjectFolderName,
} from '@/lib/project-creator/project-name'
import { childPreviewUrl } from '@/lib/dev-server-constants'
import { finishLinkedWorkspace } from '@/lib/ide/workspace-setup'

export {
  MAX_PROJECT_FOLDER_NAME,
  MAX_PROJECT_ABSOLUTE_PATH,
  extractShortProjectName,
  validateProjectFolderName,
  validateProjectAbsolutePath,
  displayNameFromSlug,
  wouldOversizeFolderFromPrompt,
} from '@/lib/project-creator/project-name'

export function sanitizeProjectFolderName(name: string): string {
  return sanitizeFolderSlug(name)
}

export function joinPath(parent: string, child: string): string {
  const sep = parent.includes('\\') ? '\\' : '/'
  return `${parent.replace(/[/\\]+$/, '')}${sep}${child}`
}

export function buildNewProjectPlan(input: NewProjectInput, pathInfo?: {
  exists: boolean
  isEmptyDir: boolean
}): NewProjectPlan {
  const folderCheck = validateProjectFolderName(input.name)
  if (!folderCheck.ok) {
    throw new Error(folderCheck.error ?? 'Invalid project name')
  }
  const pathCheck = validateProjectAbsolutePath(input.parentFolder, folderCheck.name)
  if (!pathCheck.ok) {
    throw new Error(pathCheck.error ?? 'Invalid project path')
  }
  const folderName = folderCheck.name
  const absolutePath = pathCheck.absolutePath!
  const meta = PROJECT_TEMPLATES.find((t) => t.id === input.template)!
  const files = buildTemplateFiles(input.name.trim() || folderName, folderName, input.template)

  return {
    projectName: input.name.trim() || folderName,
    folderName,
    absolutePath,
    template: input.template,
    templateLabel: meta.label,
    files,
    techStack: meta.techStack,
    commonCommands: meta.commonCommands,
    devCommand: meta.devCommand,
    exists: pathInfo?.exists ?? false,
    isEmptyDir: pathInfo?.isEmptyDir ?? false,
  }
}

export async function checkProjectPath(
  parentFolder: string,
  projectName: string
): Promise<{ exists: boolean; isEmptyDir: boolean }> {
  const api = getElectronAPI()
  if (!api?.checkAbsolutePath) return { exists: false, isEmptyDir: false }
  const folderName = sanitizeProjectFolderName(projectName)
  const absolutePath = joinPath(parentFolder, folderName)
  return api.checkAbsolutePath(absolutePath)
}

export async function selectParentFolder(): Promise<string | null> {
  const api = getElectronAPI()
  if (!api?.selectParentFolder) return null
  const res = await api.selectParentFolder()
  return res.ok && res.path ? res.path : null
}

export async function createProjectFromPlan(
  plan: NewProjectPlan,
  options: {
    overwrite: boolean
    runNpmInstall: boolean
    startDevServer: boolean
    openPreview?: boolean
  }
): Promise<CreateProjectResult> {
  if (!isElectronDesktop()) {
    throw new Error('Creating projects on disk requires the BryantLabs Agent desktop app.')
  }
  const api = getElectronAPI()
  if (!api?.scaffoldProject) {
    throw new Error('Desktop scaffold API is not available.')
  }

  const project = await useAppStore.getState().createProject({
    name: plan.projectName,
    purpose: `Greenfield ${plan.templateLabel} app created in Agent.`,
    techStack: plan.techStack,
    commonCommands: plan.commonCommands,
    projectType: plan.templateLabel,
    currentGoal: `Build ${plan.projectName}`,
  })

  const scaffold = await api.scaffoldProject(project.id, plan.absolutePath, plan.files, {
    overwrite: options.overwrite,
  })
  if (!scaffold.ok || !scaffold.path) {
    throw new Error(scaffold.error ?? 'Failed to create project files')
  }

  useDesktopStore.getState().setRepoPath(scaffold.path)
  useDesktopStore.getState().setDevServerCommand(plan.devCommand)
  /* Preview URL is set from Vite stdout when dev server starts — not a guessed port */

  useAppStore.setState({ repoScanCount: 0 })
  let meta: RepoMeta
  try {
    meta = await indexProjectFromElectronDisk(project.id, scaffold.path, (n) => {
      useAppStore.setState({ repoScanCount: n })
    })
    useAppStore.setState((s) => ({
      repoMetaByProject: { ...s.repoMetaByProject, [project.id]: meta },
      repoScanCount: null,
    }))
  } catch (e) {
    useAppStore.setState({ repoScanCount: null })
    throw e
  }

  invalidateRepoFileIndex(project.id)
  useAppStore.getState().setActiveProject(project.id)

  if (options.runNpmInstall && plan.template !== 'blank') {
    const install = await api.runNpmInstall(project.id)
    if (!install.ok) {
      throw new Error(friendlyToolError(install.error ?? 'npm install failed'))
    }
  }

  if (options.startDevServer && plan.devCommand) {
    const start = await api.startDevServer(project.id, plan.devCommand)
    if (!start.ok) {
      throw new Error(friendlyToolError(start.error ?? 'Dev server failed to start'))
    }
    const status = await api.getDevServerStatus(project.id)
    if (status.session) useDesktopStore.getState().setDevServerSession(status.session)
    useDesktopStore.getState().setDevServerStatus(status.status)
    if (options.openPreview !== false) {
      useDesktopStore.getState().setCenterTab('preview')
    }
  }

  await finishLinkedWorkspace({
    projectId: project.id,
    folderPath: scaffold.path,
    folderName: plan.folderName,
    template: plan.template,
    openEntryFile: true,
  })

  return {
    projectId: project.id,
    absolutePath: scaffold.path,
    fileCount: meta.fileCount,
  }
}

export function defaultPreviewUrl(template: ProjectTemplateId): string | null {
  switch (template) {
    case 'react-vite':
    case 'react-vite-js':
    case 'local':
    case 'electron':
      return childPreviewUrl()
    case 'blank':
      return null
    case 'nextjs':
      return 'http://localhost:3000'
    default:
      return null
  }
}
