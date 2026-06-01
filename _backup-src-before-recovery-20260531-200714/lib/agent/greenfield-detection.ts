import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import { userIntentObjectiveForRouting } from '@/lib/agent/greenfield-run-state'
import {
  detectWorkspaceStack,
  type WorkspaceStackSnapshot,
} from '@/lib/agent/workspace-stack'
import type { ProjectTemplateId } from '@/lib/project-creator/types'

export interface GreenfieldWorkspaceState {
  greenfield: boolean
  folderIsEmpty: boolean
  missingProjectScaffold: boolean
  stack: WorkspaceStackSnapshot
}

/** User wants a new app built in the linked folder (not enhance/preserve). */
export function isGreenfieldCreatePrompt(objective: string | undefined): boolean {
  const t = userIntentObjectiveForRouting(objective ?? '')
  if (!t) return false

  if (/\bfrom\s+scratch\b/i.test(t)) return true
  if (/\bnew\s+folder\b/i.test(t)) return true
  if (/\bnew\s+app\b/i.test(t)) return true
  if (/\bproduction[- ]ready\s+app\b/i.test(t)) return true
  if (/\bscaffold\s+(?:an?\s+)?(?:new\s+)?app\b/i.test(t)) return true
  if (/\b(?:build|create)\s+(?:an?\s+)?app\s+from\s+scratch\b/i.test(t)) return true
  if (/\bcreate\s+(?:an?\s+)?simple\s+app\b/i.test(t)) return true
  if (
    /\b(?:build|create|start|scaffold)\s+(?:an?\s+)?(?:new\s+)?(?:production[- ]ready\s+)?/i.test(
      t
    ) &&
    /\b(?:app|application)\b/i.test(t)
  ) {
    return true
  }
  if (
    /\b(?:build|create)\s+(?:an?\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?[\w\s-]+\s+app\b/i.test(
      t
    )
  ) {
    return true
  }
  if (/\b(?:build|create|start|scaffold|make)\b/i.test(t) && /\bmvp\b/i.test(t)) {
    return true
  }
  if (
    /\b(?:build|create|start|scaffold)\b/i.test(t) &&
    /\b(?:tracker|expense|todo|habit|inventory|counter)\b/i.test(t)
  ) {
    return true
  }
  if (/\b(?:build|create)\s+(?:an?\s+)?simple\b/i.test(t)) {
    return true
  }

  return false
}

/** @deprecated Use isGreenfieldCreatePrompt */
export function isGenericScaffoldPrompt(objective: string | undefined): boolean {
  return isGreenfieldCreatePrompt(objective)
}

export function detectGreenfieldWorkspace(
  fileMap: Pick<ProjectFileMap, 'existingPaths'>,
  opts?: { hasPackageJson?: boolean }
): GreenfieldWorkspaceState {
  const stack = detectWorkspaceStack(fileMap, opts)
  const folderIsEmpty =
    stack.fileCount === 0 ||
    (stack.kind === 'empty' && !stack.hasPackageJson && !stack.hasAppEntry)
  const missingProjectScaffold = stack.needsViteScaffold

  return {
    greenfield: false,
    folderIsEmpty,
    missingProjectScaffold,
    stack,
  }
}

export function resolveGreenfieldWorkspaceState(
  objective: string,
  fileMap: Pick<ProjectFileMap, 'existingPaths'>,
  opts?: { hasPackageJson?: boolean }
): GreenfieldWorkspaceState {
  const base = detectGreenfieldWorkspace(fileMap, opts)
  return {
    ...base,
    greenfield: isGreenfieldCreatePrompt(objective),
  }
}

/** Run Vite scaffold when greenfield prompt and workspace lacks a project baseline. */
export function shouldAutoScaffoldWorkspace(
  objective: string,
  workspace: Pick<GreenfieldWorkspaceState, 'greenfield' | 'missingProjectScaffold'>
): boolean {
  return workspace.greenfield && workspace.missingProjectScaffold
}

/** Enable scaffold routing (broad UI, create_new plan) for greenfield create prompts. */
export function shouldEnableScaffoldMode(
  objective: string,
  _appIntent?: string
): boolean {
  return isGreenfieldCreatePrompt(objective)
}

export function scaffoldTemplateLogId(template: ProjectTemplateId): string {
  if (template === 'react-vite') return 'react-vite-ts'
  return template
}

export function formatGreenfieldDetectionLog(
  state: GreenfieldWorkspaceState,
  extras?: {
    scaffoldMode?: boolean
    planningMode?: string
  }
): string {
  const parts = [
    `greenfield=${state.greenfield}`,
    `folderIsEmpty=${state.folderIsEmpty}`,
    `missingProjectScaffold=${state.missingProjectScaffold}`,
    `workspaceStack=${state.stack.kind}`,
  ]
  if (extras?.scaffoldMode != null) parts.push(`scaffoldMode=${extras.scaffoldMode}`)
  if (extras?.planningMode) parts.push(`planningMode=${extras.planningMode}`)
  return parts.join(' ')
}

export function formatGreenfieldScaffoldLog(opts: {
  template: ProjectTemplateId
  scaffoldCreated: boolean
  npmInstallStarted: boolean
  npmInstallComplete: boolean
  indexRescanned: boolean
  continuingAfterScaffold?: boolean
  error?: string
}): string {
  const parts = [
    `scaffoldTemplate=${scaffoldTemplateLogId(opts.template)}`,
    `scaffoldCreated=${opts.scaffoldCreated}`,
    `npmInstallStarted=${opts.npmInstallStarted}`,
    `npmInstallComplete=${opts.npmInstallComplete}`,
    `indexRescanned=${opts.indexRescanned}`,
  ]
  if (opts.continuingAfterScaffold) {
    parts.push('continuingAfterScaffold=true')
  }
  if (opts.error) parts.push(`scaffoldError=${opts.error.replace(/\s+/g, '_').slice(0, 80)}`)
  return parts.join(' ')
}
