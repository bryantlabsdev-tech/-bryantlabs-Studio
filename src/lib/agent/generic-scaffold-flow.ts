import { buildTemplateFiles } from '@/lib/project-creator/templates'
import type { ProjectTemplateId } from '@/lib/project-creator/types'
import { productIntentDisplayName, type ProductIntent } from '@/lib/agent/product-intent'
import {
  devCommandForTemplate,
  resolveGenericScaffoldTemplate,
} from '@/lib/agent/generic-scaffold-template'
import {
  formatGreenfieldScaffoldLog,
  scaffoldTemplateLogId,
} from '@/lib/agent/greenfield-detection'
import {
  detectWorkspaceStack,
  formatWorkspaceStackLog,
  type WorkspaceStackSnapshot,
} from '@/lib/agent/workspace-stack'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useDesktopStore } from '@/store/useDesktopStore'
import { rescanProjectRepo } from '@/lib/repo/service'
import { useAppStore } from '@/store/useAppStore'
import { syncActiveProjectSnapshot } from '@/lib/active-project'
import { loadIndexedPathCatalog } from '@/lib/agent/paths'
import { buildProjectFileMap } from '@/lib/agent/project-file-map'
import { childPreviewUrl } from '@/lib/dev-server-constants'

export class GreenfieldScaffoldError extends Error {
  readonly code:
    | 'scaffold_failed'
    | 'npm_install_failed'
    | 'rescan_failed'
    | 'no_desktop'
    | 'scaffold_continuation_failed'
    | 'post_scaffold_handoff_timeout'
    | 'planning_timeout'
    | 'index_timeout'
    | 'repo_graph_timeout'
  readonly suggestedAction: string

  constructor(
    message: string,
    code: GreenfieldScaffoldError['code'],
    suggestedAction: string
  ) {
    super(message)
    this.name = 'GreenfieldScaffoldError'
    this.code = code
    this.suggestedAction = suggestedAction
  }
}

export interface GenericScaffoldResult {
  scaffolded: boolean
  filesWritten: number
  ranNpmInstall: boolean
  npmInstallStarted: boolean
  npmInstallComplete: boolean
  indexRescanned: boolean
  template: ProjectTemplateId
  stack: WorkspaceStackSnapshot
  logLine: string
  error?: string
}

async function hasPackageJsonOnDisk(projectId: string): Promise<boolean> {
  if (!isElectronDesktop()) return false
  const api = getElectronAPI()
  if (!api?.readFile) return false
  const res = await api.readFile(projectId, 'package.json')
  return Boolean(res.ok && res.content?.trim())
}

/**
 * Ensure linked workspace has a Vite + React + TypeScript baseline for greenfield runs.
 */
export async function ensureGenericWorkspaceScaffold(opts: {
  projectId: string
  repoPath: string
  fileMap: ProjectFileMap
  /** When set (child project), stack detection uses paths under that folder only. */
  scaffoldFileMap?: ProjectFileMap
  productIntent: ProductIntent | string
  objective?: string
  template?: ProjectTemplateId
  /** When true, npm install failure fails the run (greenfield). */
  requireNpmInstall?: boolean
  /** Do not repoint the linked repo to the scaffold cwd (child project under BLAI). */
  preserveLinkedRepoPath?: boolean
  onStatus?: (message: string) => void
}): Promise<GenericScaffoldResult> {
  const emit = (msg: string) => opts.onStatus?.(msg)
  const mapForStack = opts.scaffoldFileMap ?? opts.fileMap
  const hasPkg =
    opts.scaffoldFileMap != null
      ? mapForStack.existingPaths.has('package.json')
      : await hasPackageJsonOnDisk(opts.projectId)
  const stack = detectWorkspaceStack(mapForStack, { hasPackageJson: hasPkg })
  const stackLog = formatWorkspaceStackLog(stack)

  const template =
    opts.template ??
    (opts.objective ? resolveGenericScaffoldTemplate(opts.objective) : 'react-vite')

  if (!stack.needsViteScaffold) {
    return {
      scaffolded: false,
      filesWritten: 0,
      ranNpmInstall: false,
      npmInstallStarted: false,
      npmInstallComplete: false,
      indexRescanned: false,
      template,
      stack,
      logLine: `${stackLog} scaffoldSkipped=already_has_project`,
    }
  }

  if (!isElectronDesktop()) {
    const err = 'Greenfield scaffold requires the BryantLabs Agent desktop app.'
    return {
      scaffolded: false,
      filesWritten: 0,
      ranNpmInstall: false,
      npmInstallStarted: false,
      npmInstallComplete: false,
      indexRescanned: false,
      template,
      stack,
      logLine: formatGreenfieldScaffoldLog({
        template,
        scaffoldCreated: false,
        npmInstallStarted: false,
        npmInstallComplete: false,
        indexRescanned: false,
        error: err,
      }),
      error: err,
    }
  }

  const api = getElectronAPI()
  if (!api?.scaffoldProject) {
    const err = 'Desktop scaffold API unavailable — restart the app.'
    return {
      scaffolded: false,
      filesWritten: 0,
      ranNpmInstall: false,
      npmInstallStarted: false,
      npmInstallComplete: false,
      indexRescanned: false,
      template,
      stack,
      logLine: `${stackLog} scaffoldSkipped=no_scaffold_api`,
      error: err,
    }
  }

  const displayName = productIntentDisplayName(opts.productIntent)
  const folderSlug = displayName.replace(/\s+/g, '-').toLowerCase().slice(0, 32) || 'app'
  const files = buildTemplateFiles(displayName, folderSlug, template)

  emit(`Scaffolding ${scaffoldTemplateLogId(template)} (${files.length} files)…`)
  const scaffold = await api.scaffoldProject(opts.projectId, opts.repoPath, files, {
    overwrite: stack.fileCount > 0,
    preserveLinkedRepoPath: opts.preserveLinkedRepoPath,
  })

  if (!scaffold.ok) {
    const err = scaffold.error ?? 'Could not write project files to the linked folder.'
    return {
      scaffolded: false,
      filesWritten: 0,
      ranNpmInstall: false,
      npmInstallStarted: false,
      npmInstallComplete: false,
      indexRescanned: false,
      template,
      stack,
      logLine: formatGreenfieldScaffoldLog({
        template,
        scaffoldCreated: false,
        npmInstallStarted: false,
        npmInstallComplete: false,
        indexRescanned: false,
        error: err,
      }),
      error: err,
    }
  }

  if (!opts.preserveLinkedRepoPath) {
    useDesktopStore.getState().setRepoPath(scaffold.path ?? opts.repoPath)
  }
  useDesktopStore.getState().setDevServerCommand(devCommandForTemplate(template))

  let npmInstallStarted = false
  let npmInstallComplete = false
  let ranNpmInstall = false
  if (api.runNpmInstall && !hasPkg) {
    npmInstallStarted = true
    emit('npmInstallStarted=true — running npm install…')
    const install = await api.runNpmInstall(opts.projectId, {
      cwd: opts.preserveLinkedRepoPath ? opts.repoPath : undefined,
    })
    ranNpmInstall = true
    npmInstallComplete = Boolean(install.ok)
    if (!install.ok) {
      const err = `npm install failed: ${install.error ?? 'unknown error'}. Check Node/npm in PATH and network, then retry the agent run.`
      if (opts.requireNpmInstall) {
        return {
          scaffolded: true,
          filesWritten: files.length,
          ranNpmInstall,
          npmInstallStarted,
          npmInstallComplete: false,
          indexRescanned: false,
          template,
          stack,
          logLine: formatGreenfieldScaffoldLog({
            template,
            scaffoldCreated: true,
            npmInstallStarted,
            npmInstallComplete: false,
            indexRescanned: false,
            error: err,
          }),
          error: err,
        }
      }
      emit(err)
    } else {
      emit('npmInstallComplete=true')
    }
  }

  let indexRescanned = false
  try {
    const meta = await rescanProjectRepo(opts.projectId, (n) => {
      useAppStore.setState({ repoScanCount: n })
    })
    useAppStore.setState((s) => ({
      repoMetaByProject: { ...s.repoMetaByProject, [opts.projectId]: meta },
      repoScanCount: null,
    }))
    syncActiveProjectSnapshot()
    indexRescanned = true
    emit('indexRescanned=true')
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Rescan failed'
    emit(`indexRescanned=false warning=${msg}`)
    if (opts.requireNpmInstall) {
      return {
        scaffolded: true,
        filesWritten: files.length,
        ranNpmInstall,
        npmInstallStarted,
        npmInstallComplete,
        indexRescanned: false,
        template,
        stack,
        logLine: formatGreenfieldScaffoldLog({
          template,
          scaffoldCreated: true,
          npmInstallStarted,
          npmInstallComplete,
          indexRescanned: false,
          error: `Index rescan failed: ${msg}. Use Settings → Rescan index.`,
        }),
        error: `Index rescan failed: ${msg}. Use Settings → Rescan index.`,
      }
    }
  }

  useDesktopStore.getState().setPreviewUrl(childPreviewUrl())

  const afterCatalog = await loadIndexedPathCatalog(opts.projectId)
  const afterMap = await buildProjectFileMap(opts.projectId, afterCatalog)
  const afterStack = detectWorkspaceStack(afterMap, { hasPackageJson: true })

  return {
    scaffolded: true,
    filesWritten: files.length,
    ranNpmInstall,
    npmInstallStarted,
    npmInstallComplete,
    indexRescanned,
    template,
    stack: afterStack,
    logLine: formatGreenfieldScaffoldLog({
      template,
      scaffoldCreated: true,
      npmInstallStarted,
      npmInstallComplete,
      indexRescanned,
    }),
  }
}
