import type { CreateBuildIntent } from '@/lib/project-creator/create-build-types'
import { DEFAULT_CREATE_BUILD_OPTIONS } from '@/lib/project-creator/create-build-types'
import type { CreateBuildFlowResult } from '@/lib/project-creator/create-build-types'
import { runCreateBuildFlow } from '@/lib/project-creator/create-build-flow'
import { resolveGreenfieldParentFolder } from '@/lib/project-creator/greenfield-parent'
import {
  buildNewProjectPlan,
  checkProjectPath,
  validateProjectFolderName,
} from '@/lib/project-creator/service'
import type { CreateBuildProgressCallback } from '@/lib/project-creator/create-build-flow'
import { useAppStore } from '@/store/useAppStore'

export interface InstantGreenfieldResult extends CreateBuildFlowResult {
  buildTask: string
}

async function resolveUniqueFolderName(
  parentFolder: string,
  baseName: string
): Promise<{ folderName: string; pathInfo: { exists: boolean; isEmptyDir: boolean } }> {
  for (let i = 0; i < 24; i++) {
    const folderName = i === 0 ? baseName : `${baseName}-${i + 1}`
    const pathInfo = await checkProjectPath(parentFolder, folderName)
    if (!pathInfo.exists || pathInfo.isEmptyDir) {
      return { folderName, pathInfo }
    }
  }
  throw new Error(`Too many folders named like "${baseName}". Pick a different name or remove old projects.`)
}

/** Scaffold, install, dev server, and index — no configuration wizard. */
export async function runInstantGreenfieldBuild(
  intent: CreateBuildIntent,
  originalRequest: string,
  onProgress?: CreateBuildProgressCallback
): Promise<InstantGreenfieldResult> {
  const parentFolder = await resolveGreenfieldParentFolder()
  const folderCheck = validateProjectFolderName(intent.projectName)
  if (!folderCheck.ok) {
    throw new Error(folderCheck.error ?? 'Invalid project folder name')
  }
  const { folderName, pathInfo } = await resolveUniqueFolderName(parentFolder, folderCheck.name)

  const plan = buildNewProjectPlan(
    {
      name: folderName,
      parentFolder,
      template: intent.template,
    },
    pathInfo
  )

  const result = await runCreateBuildFlow(
    plan,
    originalRequest,
    {
      ...DEFAULT_CREATE_BUILD_OPTIONS,
      overwrite: pathInfo.isEmptyDir,
      startAgentTask: false,
    },
    onProgress
  )

  useAppStore.getState().setActiveProject(result.projectId)

  return {
    ...result,
    buildTask: intent.firstBuildTask,
  }
}
