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
  onLog?: (line: string) => void
}): Promise<GreenfieldFolderBootstrapResult> {
  const emit = (line: string) => opts.onLog?.(line)
  const objective = opts.objective

  if (!isGreenfieldCreatePrompt(objective)) {
    const catalog = await loadIndexedPathCatalog(opts.projectId)
    return {
      bootstrapped: false,
      fileMap: opts.fileMap,
      indexedCount: catalog.entries.length,
      rescanned: false,
    }
  }

  emit('greenfield=true')

  const hasPkg = opts.fileMap.existingPaths.has('package.json')
  const state = resolveGreenfieldWorkspaceState(objective, opts.fileMap, {
    hasPackageJson: hasPkg,
  })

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
    productIntent,
    objective,
    template: resolveGenericScaffoldTemplate(objective),
    requireNpmInstall: true,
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
