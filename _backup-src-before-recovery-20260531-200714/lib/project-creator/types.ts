export type ProjectTemplateId =
  | 'react-vite'
  | 'react-vite-js'
  | 'blank'
  | 'nextjs'
  | 'electron'
  | 'local'

/** Templates shown in the New Project dialog. */
export const NEW_PROJECT_UI_TEMPLATE_IDS: ProjectTemplateId[] = [
  'react-vite',
  'react-vite-js',
  'blank',
]

export interface ScaffoldFile {
  path: string
  content: string
}

export interface NewProjectInput {
  name: string
  parentFolder: string
  template: ProjectTemplateId
  purpose?: string
}

export interface NewProjectPlan {
  projectName: string
  folderName: string
  absolutePath: string
  template: ProjectTemplateId
  templateLabel: string
  files: ScaffoldFile[]
  techStack: string
  commonCommands: string
  devCommand: string
  exists: boolean
  isEmptyDir: boolean
}

export interface CreateProjectResult {
  projectId: string
  absolutePath: string
  fileCount: number
}
