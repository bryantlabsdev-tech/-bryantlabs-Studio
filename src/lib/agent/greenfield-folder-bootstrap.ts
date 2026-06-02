import { loadIndexedPathCatalog } from '@/lib/agent/paths'
import { buildProjectFileMap, type ProjectFileMap } from '@/lib/agent/project-file-map'
import { ensureGenericWorkspaceScaffold } from '@/lib/agent/generic-scaffold-flow'
import {
  formatGreenfieldDetectionLog,
  isGreenfieldCreatePrompt,
  resolveGreenfieldWorkspaceState,
  shouldAutoScaffoldWorkspace,
} from '@/lib/agent/greenfield-detection'
import { inferProductIntent } from '@/lib/agent/product-intent'
import { resolveGenericScaffoldTemplate } from '@/lib/agent/generic-scaffold-template'
import { filterFileMapToChildProject } from '@/lib/agent/greenfield-child-project'

export interface GreenfieldFolderBootstrapResult {
  bootstrapped: boolean
  fileMap: ProjectFileMap
  indexedCount: number
  rescanned: boolean
}

/**
 * For greenfield create prompts on empty/missing scaffold folders: write Vite React TS,
 * npm install, and rescan index before planning/generation.
 */
export async function runGreenfieldFolderBootstrapIfNeeded(opts: {
  projectId: string
  objective: string
  repoPath: string
  fileMap: ProjectFileMap
  /** Keep Electron linked folder on BLAI root when scaffolding a child project. */
  preserveLinkedRepoPath?: boolean
  /** Relative dir under linked repo (e.g. projects/calculator-app). */
  childRelDir?: string
  /**
   * Scaffold an empty linked folder even when the prompt is not a textbook
   * "build X from scratch" greenfield phrasing. An empty workspace has nothing
   * to edit, so the only sensible action is to scaffold a baseline app.
   */
  scaffoldEmptyWorkspace?: boolean
  onLog?: (line: string) => void
}): Promise<GreenfieldFolderBootstrapResult> {
  const emit = (line: string) => opts.onLog?.(line)
  const objective = opts.objective
  const greenfieldByPrompt = isGreenfieldCreatePrompt(objective)

  if (!greenfieldByPrompt && !opts.scaffoldEmptyWorkspace) {
    const catalog = await loadIndexedPathCatalog(opts.projectId)
    return {
      bootstrapped: false,
      fileMap: opts.fileMap,
      indexedCount: catalog.entries.length,
      rescanned: false,
    }
  }

  emit(`greenfield=${greenfieldByPrompt} scaffoldEmptyWorkspace=${Boolean(opts.scaffoldEmptyWorkspace)}`)

  const mapForScaffold = opts.childRelDir
    ? filterFileMapToChildProject(opts.fileMap, opts.childRelDir)
    : opts.fileMap
  const hasPkg = mapForScaffold.existingPaths.has('package.json')
  const baseState = resolveGreenfieldWorkspaceState(objective, mapForScaffold, {
    hasPackageJson: hasPkg,
  })
  // An empty folder is greenfield by workspace state even if the prompt wording
  // didn't match the create-prompt regex.
  const state =
    greenfieldByPrompt || !baseState.folderIsEmpty
      ? baseState
      : { ...baseState, greenfield: true }

  emit(
    formatGreenfieldDetectionLog(state, {
      scaffoldMode: true,
      planningMode: 'create_new',
    })
  )
  emit(`folderIsEmpty=${state.folderIsEmpty}`)
  emit(`missingProjectScaffold=${state.missingProjectScaffold}`)

  if (!shouldAutoScaffoldWorkspace(objective, state)) {
    const catalog = await loadIndexedPathCatalog(opts.projectId)
    return {
      bootstrapped: false,
      fileMap: opts.fileMap,
      indexedCount: catalog.entries.length,
      rescanned: false,
    }
  }

  emit('autoScaffoldStarted=true')
  const productIntent = inferProductIntent(objective)
  const scaffold = await ensureGenericWorkspaceScaffold({
    projectId: opts.projectId,
    repoPath: opts.repoPath,
    fileMap: opts.fileMap,
    scaffoldFileMap: mapForScaffold,
    productIntent,
    objective,
    template: resolveGenericScaffoldTemplate(objective),
    requireNpmInstall: true,
    preserveLinkedRepoPath: opts.preserveLinkedRepoPath,
    onStatus: emit,
  })

  if (scaffold.npmInstallStarted) emit('npmInstallStarted=true')
  if (scaffold.npmInstallComplete) emit('npmInstallComplete=true')
  if (scaffold.indexRescanned) emit('indexRescanned=true')
  emit(`continueOriginalPrompt=${scaffold.scaffolded ? 'true' : 'false'}`)
  emit(scaffold.logLine)

  if (scaffold.error && !scaffold.scaffolded) {
    throw new Error(scaffold.error)
  }

  const catalog = await loadIndexedPathCatalog(opts.projectId)
  const fileMap = await buildProjectFileMap(opts.projectId, catalog)

  return {
    bootstrapped: scaffold.scaffolded,
    fileMap,
    indexedCount: catalog.entries.length,
    rescanned: scaffold.indexRescanned,
  }
}
