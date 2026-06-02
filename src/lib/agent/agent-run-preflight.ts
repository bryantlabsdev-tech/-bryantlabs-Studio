import { loadIndexedPathCatalog, type IndexedPathCatalog } from '@/lib/agent/paths'
import {
  buildProjectFileMap,
  recordDiscoveredFiles,
  createEmptyPlanDiscoveryDiagnostics,
  type PlanDiscoveryDiagnostics,
  type ProjectFileMap,
} from '@/lib/agent/project-file-map'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { runGreenfieldFolderBootstrapIfNeeded } from '@/lib/agent/greenfield-folder-bootstrap'
import { isGreenfieldAppTask } from '@/lib/agent/user-prompt'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { rescanProjectRepo } from '@/lib/repo/service'
import { syncActiveProjectSnapshot } from '@/lib/active-project'
import {
  formatGreenfieldChildProjectLog,
  isBlaiIdeWorkspace,
  isExplicitBlaiIdeWorkObjective,
  resolveGreenfieldChildProjectTarget,
  shouldIsolateGreenfieldInChildProject,
} from '@/lib/agent/greenfield-child-project'

export class AgentRunPreflightError extends Error {
  readonly code: 'no_repo' | 'no_index' | 'blai_self' | 'no_package_json'
  readonly suggestedAction: string

  constructor(
    message: string,
    code: AgentRunPreflightError['code'],
    suggestedAction: string
  ) {
    super(message)
    this.name = 'AgentRunPreflightError'
    this.code = code
    this.suggestedAction = suggestedAction
  }
}

export { isBlaiIdeWorkspace } from '@/lib/agent/greenfield-child-project'

async function hasPackageJson(projectId: string): Promise<boolean> {
  if (!isElectronDesktop()) return true
  const api = getElectronAPI()
  if (!api?.readFile) return true
  const res = await api.readFile(projectId, 'package.json')
  return Boolean(res.ok && res.content?.trim())
}

export interface AgentRunPreflightResult {
  catalog: IndexedPathCatalog
  fileMap: ProjectFileMap
  planDiscovery: PlanDiscoveryDiagnostics
  /** Linked workspace root (BLAI repo or external app folder). */
  repoPath: string
  indexedCount: number
  warnings: string[]
  rescanned: boolean
  greenfieldBootstrapped: boolean
  /** When set, npm/build/preview run in this cwd (child project under BLAI). */
  greenfieldChildProjectCwd: string | null
  greenfieldChildProjectDir: string | null
}

/**
 * Ensures the target project is linked, indexed, and safe to edit before an agent run.
 */
export async function ensureProjectReadyForAgentRun(opts: {
  projectId: string
  objective: string
  autoRescan?: boolean
  /** When true, empty index is allowed (generic scaffold will populate workspace). */
  allowEmptyIndex?: boolean
  onLog?: (line: string) => void
}): Promise<AgentRunPreflightResult> {
  const { projectId, objective, autoRescan = true, allowEmptyIndex = false, onLog } = opts
  const warnings: string[] = []

  if (!isElectronDesktop()) {
    throw new AgentRunPreflightError(
      'Run Agent requires the BryantLabs Agent desktop app.',
      'no_repo',
      'Launch with npm run electron:dev'
    )
  }

  let repoPath = useDesktopStore.getState().repoPath
  if (!repoPath) {
    const api = getElectronAPI()
    if (api?.getRepoPath) {
      const { path } = await api.getRepoPath(projectId)
      if (path) {
        useDesktopStore.getState().setRepoPath(path)
        repoPath = path
      }
    }
  }

  if (!repoPath) {
    throw new AgentRunPreflightError(
      'No project folder linked. Select the BryantLabs Agent workspace or an app folder, then rescan.',
      'no_repo',
      'Settings → Select folder → Rescan index'
    )
  }

  let greenfieldChildProjectCwd: string | null = null
  let greenfieldChildProjectDir: string | null = null

  const childTarget = resolveGreenfieldChildProjectTarget(repoPath, objective)
  if (childTarget) {
    greenfieldChildProjectCwd = childTarget.childCwd
    greenfieldChildProjectDir = childTarget.childRelDir
    onLog?.(formatGreenfieldChildProjectLog(childTarget))
    onLog?.('greenfieldChildProjectIsolate=true')
  } else if (
    isBlaiIdeWorkspace(repoPath) &&
    isGreenfieldAppTask(objective) &&
    !isExplicitBlaiIdeWorkObjective(objective)
  ) {
    throw new AgentRunPreflightError(
      'Could not resolve a child project folder for this greenfield app request.',
      'blai_self',
      'Rephrase as e.g. "Build a calculator app from scratch"'
    )
  } else if (isBlaiIdeWorkspace(repoPath) && !isExplicitBlaiIdeWorkObjective(objective)) {
    warnings.push(
      'Linked folder is the BLAI IDE repo — agent edits may modify the IDE unless you ask to work on BLAI itself.'
    )
  }

  const bootstrapRepoPath = greenfieldChildProjectCwd ?? repoPath

  const hasPkg = await hasPackageJson(projectId)
  if (!hasPkg && !greenfieldChildProjectCwd) {
    warnings.push(
      'No package.json in the linked folder — npm install/build verification may be skipped.'
    )
  }

  const greenfieldCreate = isGreenfieldCreatePrompt(objective)

  let catalog = await loadIndexedPathCatalog(projectId)
  let rescanned = false

  if (catalog.entries.length === 0 && autoRescan) {
    try {
      const meta = await rescanProjectRepo(projectId, (n) => {
        useAppStore.setState({ repoScanCount: n })
      })
      useAppStore.setState((s) => ({
        repoMetaByProject: { ...s.repoMetaByProject, [projectId]: meta },
        repoScanCount: meta.fileCount ?? null,
      }))
      syncActiveProjectSnapshot()
      catalog = await loadIndexedPathCatalog(projectId)
      rescanned = true
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Rescan failed'
      throw new AgentRunPreflightError(
        `Could not index the project: ${msg}`,
        'no_index',
        'Settings → Rescan index (check folder permissions)'
      )
    }
  }

  // After an auto-rescan attempt, an empty index means the linked folder has no
  // indexable source on disk — i.e. a brand-new/empty project that is *ready to
  // scaffold*, not a folder that needs manual indexing. Treat it as scaffold-ready
  // regardless of the prompt wording, so greenfield creation is never blocked by a
  // missing index (and never mislabeled "No indexed source files").
  const workspaceIsEmpty = catalog.entries.length === 0 && rescanned
  const scaffoldReady = greenfieldCreate || workspaceIsEmpty

  if (catalog.entries.length === 0 && !allowEmptyIndex && !scaffoldReady) {
    throw new AgentRunPreflightError(
      'No indexed source files for this project. Link a folder and run Rescan index before starting the agent.',
      'no_index',
      'Settings → Select folder → Rescan index'
    )
  }

  if (workspaceIsEmpty && !greenfieldCreate) {
    onLog?.('emptyWorkspace=true scaffoldReady=true reason=empty_folder_ready_to_scaffold')
  }

  let fileMap = await buildProjectFileMap(projectId, catalog)
  let greenfieldBootstrapped = false

  if (scaffoldReady && bootstrapRepoPath) {
    try {
      const boot = await runGreenfieldFolderBootstrapIfNeeded({
        projectId,
        objective,
        repoPath: bootstrapRepoPath,
        fileMap,
        preserveLinkedRepoPath: shouldIsolateGreenfieldInChildProject(repoPath, objective),
        childRelDir: greenfieldChildProjectDir ?? undefined,
        scaffoldEmptyWorkspace: workspaceIsEmpty,
        onLog,
      })
      if (boot.bootstrapped) {
        greenfieldBootstrapped = true
        fileMap = boot.fileMap
        catalog = await loadIndexedPathCatalog(projectId)
        rescanned = rescanned || boot.rescanned
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new AgentRunPreflightError(
        `Greenfield bootstrap failed: ${msg}`,
        'no_index',
        'Check folder permissions, then retry Run Agent.'
      )
    }
  }

  const planDiscovery = recordDiscoveredFiles(
    createEmptyPlanDiscoveryDiagnostics(),
    fileMap
  )

  if (fileMap.missingOnDisk.length > 0) {
    warnings.push(
      `${fileMap.missingOnDisk.length} indexed file(s) missing on disk — plan uses verified disk paths only`
    )
  }

  return {
    catalog,
    fileMap,
    planDiscovery,
    repoPath,
    indexedCount: catalog.entries.length,
    warnings,
    rescanned,
    greenfieldBootstrapped,
    greenfieldChildProjectCwd,
    greenfieldChildProjectDir,
  }
}
