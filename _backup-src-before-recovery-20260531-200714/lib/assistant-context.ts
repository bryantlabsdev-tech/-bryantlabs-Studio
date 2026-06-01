import type { AssistantMode, ProjectProfile } from '@/types'
import type { PerformanceTier } from '@/lib/performance/tier'
import type { RepoTraceMode } from '@/types/repo'
import { getModeConfig } from '@/lib/modes'
import { buildProjectContext } from '@/lib/projects'
import { buildRepoContextBlock } from '@/lib/repo/context'
import { getIdePriorityPaths } from '@/lib/ide/context-paths'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { usePerformanceStore, getActiveTierConfig } from '@/store/usePerformanceStore'
import { rankContextFiles, rankedPathsOnly } from '@/lib/performance/context-ranker'
import { getResponseModeConfig, getTierConfig } from '@/lib/performance/tier'

export interface BuildContextOptions {
  project: ProjectProfile | null
  userQuery: string
  mode: AssistantMode
  includeRepo?: boolean
  repoTraceMode?: RepoTraceMode
  /** Open editor file + working set — prioritized in repo reasoning */
  priorityPaths?: string[]
  skipRanker?: boolean
  /** Cap repo/workspace context for cloud token saver */
  cloudTokenSaver?: boolean
  maxRepoFiles?: number
  /**
   * Pin context sizing/ranking to this tier (agent runs use balanced so
   * execution mode does not change reasoning context).
   */
  fixedContextTier?: PerformanceTier
}

export async function buildAssistantSystemPrompt(
  options: BuildContextOptions
): Promise<string> {
  const { project, userQuery, mode, includeRepo = true } = options
  const perf = usePerformanceStore.getState()
  const responseCfg = perf.responseMode ? getResponseModeConfig(perf.responseMode) : null
  const effectiveMode = responseCfg?.assistantMode ?? mode
  const tierCfg = options.fixedContextTier
    ? getTierConfig(options.fixedContextTier)
    : getActiveTierConfig()
  const cloudSaver = options.cloudTokenSaver === true
  const maxRepoFiles = options.maxRepoFiles ?? (cloudSaver ? 3 : undefined)
  const saverTierCfg = cloudSaver ? getTierConfig('fast') : tierCfg
  const modeConfig = getModeConfig(effectiveMode)
  const parts = [modeConfig.systemPrompt]

  const projectContext = project ? buildProjectContext(project) : ''
  if (projectContext && !cloudSaver) {
    parts.push(`\n\n---\n\n# Current Project Context\n\n${projectContext}`)
  } else if (projectContext && cloudSaver) {
    const brief = projectContext.slice(0, 400)
    parts.push(`\n\n---\n\n# Project (brief)\n\n${brief}${projectContext.length > 400 ? '…' : ''}`)
  }

  let priorityPaths = options.priorityPaths ?? getIdePriorityPaths()
  if (cloudSaver && maxRepoFiles) {
    priorityPaths = priorityPaths.slice(0, maxRepoFiles)
  }

  if (project && !options.skipRanker && !cloudSaver) {
    const ranked = await rankContextFiles(project.id, userQuery, tierCfg.tier)
    usePerformanceStore.setState({ rankedFiles: ranked })
    const rankedPaths = rankedPathsOnly(ranked)
    if (rankedPaths.length) {
      priorityPaths = [...new Set([...rankedPaths, ...priorityPaths])].slice(
        0,
        tierCfg.maxPriorityPaths
      )
    }
  }

  if (project) {
    const ws = useWorkspaceStore.getState()
    const refreshStaleMs = tierCfg.tier === 'fast' ? 60_000 : 30_000
    if (ws.projectId !== project.id) {
      ws.hydrate(project.id)
      await ws.refreshContext(userQuery)
    } else if (Date.now() - ws.lastBuiltAt > refreshStaleMs) {
      void ws.refreshContext(userQuery)
    }
    if (ws.contextMarkdown) {
      const md = cloudSaver
        ? ws.contextMarkdown.slice(0, saverTierCfg.maxWorkspaceContextChars)
        : ws.contextMarkdown
      parts.push(`\n\n---\n\n${md}`)
    }
  }

  const shouldIncludeRepo =
    includeRepo &&
    project &&
    (cloudSaver ||
      options.fixedContextTier != null ||
      tierCfg.tier !== 'fast' ||
      effectiveMode === 'ask-repo' ||
      effectiveMode === 'debug-error')

  if (shouldIncludeRepo && project) {
    const repoContext = await buildRepoContextBlock(project.id, userQuery, effectiveMode, {
      traceMode: cloudSaver ? 'minimal' : options.repoTraceMode,
      priorityPaths: priorityPaths.length ? priorityPaths : undefined,
      tier: cloudSaver ? 'fast' : tierCfg.tier,
    })
    if (repoContext) {
      parts.push(`\n\n---\n\n${repoContext}`)
    }
  }

  return parts.join('')
}
