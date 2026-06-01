import type { ProjectTemplateId } from '@/lib/project-creator/types'

export type CreateBuildStepId =
  | 'understanding'
  | 'confirm'
  | 'scaffold'
  | 'install'
  | 'devserver'
  | 'index'
  | 'preview'
  | 'agent'
  | 'done'
  | 'error'

export type CreateBuildStepStatus =
  | 'pending'
  | 'active'
  | 'done'
  | 'warning'
  | 'error'
  | 'skipped'

export interface CreateBuildTimelineStep {
  id: CreateBuildStepId
  label: string
  status: CreateBuildStepStatus
  detail?: string
}

export interface CreateBuildIntent {
  projectName: string
  displayName: string
  template: ProjectTemplateId
  firstBuildTask: string
  projectType: string
  /** True when the original prompt would have produced an oversized folder name. */
  folderNameTruncated?: boolean
}

export interface CreateBuildAdvancedOptions {
  runNpmInstall: boolean
  startDevServer: boolean
  autoIndex: boolean
  openPreview: boolean
  startAgentTask: boolean
  overwrite: boolean
}

export const DEFAULT_CREATE_BUILD_OPTIONS: CreateBuildAdvancedOptions = {
  runNpmInstall: true,
  startDevServer: true,
  autoIndex: true,
  openPreview: true,
  startAgentTask: true,
  overwrite: false,
}

export interface CreateBuildFlowResult {
  projectId: string
  absolutePath: string
  fileCount: number
  previewUrl: string | null
}
