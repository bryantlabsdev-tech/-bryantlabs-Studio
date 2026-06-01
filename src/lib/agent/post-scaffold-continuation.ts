import type { AppSettings } from '@/types'
import type { GreenfieldAppPlan } from '@/lib/agent/greenfield-planner'
import { formatGreenfieldPlanLog } from '@/lib/agent/greenfield-planner'
import { planGreenfieldAppWithLlm } from '@/lib/agent/greenfield-llm-planner'
import { applyGreenfieldPlanFileExpansion } from '@/lib/agent/greenfield-generation-paths'
import {
  AgentStageTimeoutError,
  formatBundleGenerationScheduledLog,
  LOG_INDEX_TIMEOUT,
  LOG_INDEX_TIMEOUT_TIMER_STARTED,
  LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT,
  POST_SCAFFOLD_HANDOFF_GUARD_MS,
  runTimedStage,
} from '@/lib/agent/agent-stage-timeout'
import {
  refreshWorkspaceStateAfterScaffold,
  POST_SCAFFOLD_GENERATION_STARTED_LOG,
  POST_SCAFFOLD_PLAN_REBUILT_LOG,
  type RefreshedWorkspaceState,
} from '@/lib/agent/post-scaffold-pipeline'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { resolveGreenfieldChildProjectTarget } from '@/lib/agent/greenfield-child-project'

export const SCAFFOLD_CONTINUATION_FAILED_LOG = 'scaffoldContinuationFailed=true'
export const POST_SCAFFOLD_HANDOFF_TIMEOUT_CODE = 'post_scaffold_handoff_timeout'

export const REFRESH_WORKSPACE_LOG = 'refreshWorkspaceState=true'
export const POST_SCAFFOLD_CONTINUATION_STARTED_LOG = 'postScaffoldContinuationStarted=true'

const REFRESH_TIMEOUT_MS = 25_000

export interface ScaffoldHandoffMeta {
  scaffoldCreated: boolean
  npmInstallComplete: boolean
  indexRescanned: boolean
}

export interface PostScaffoldHandoffResult {
  ok: boolean
  refreshed?: RefreshedWorkspaceState
  greenfieldPlan?: GreenfieldAppPlan
  message?: string
  suggestedAction?: string
  failureDetail?: string
}

export function formatScaffoldContinuationFailureDetail(opts: {
  scaffoldCreated: boolean
  npmInstallComplete: boolean
  indexRescanned: boolean
  cwd: string
  fileCountOnDisk: number
  packageJsonExists: boolean
  reason: string
}): string {
  return [
    'scaffold_continuation_failed',
    `scaffoldCreated=${opts.scaffoldCreated}`,
    `npmInstallComplete=${opts.npmInstallComplete}`,
    `indexRescanned=${opts.indexRescanned}`,
    `cwd=${opts.cwd || 'unknown'}`,
    `fileCountOnDisk=${opts.fileCountOnDisk}`,
    `packageJsonExists=${opts.packageJsonExists}`,
    `reason=${opts.reason.replace(/\s+/g, '_').slice(0, 120)}`,
  ].join(' ')
}

async function resolveRepoCwd(projectId: string, fallback?: string): Promise<string> {
  if (fallback) return fallback
  if (isElectronDesktop()) {
    try {
      const api = getElectronAPI()
      const { path } = await api?.getRepoPath(projectId) ?? { path: '' }
      return path ?? ''
    } catch {
      return ''
    }
  }
  return ''
}

function createHandoffEmitter(onStatus?: (message: string) => void) {
  let milestoneHit = false
  const emit = (msg: string) => {
    onStatus?.(msg)
    if (
      msg.includes('refreshWorkspaceState=true') ||
      msg.includes('postScaffoldPlanRebuilt=true') ||
      msg.includes('planGreenfieldAppWithLlm') ||
      msg.includes('bundleGenerationDecision=true') ||
      msg.includes('scaffoldContinuationFailed=true')
    ) {
      milestoneHit = true
    }
  }
  return { emit, hasMilestone: () => milestoneHit }
}

function handoffGuardRace<T>(
  work: () => Promise<T>,
  hasMilestone: () => boolean,
  emit: (msg: string) => void
): Promise<T> {
  let guardTimer: ReturnType<typeof setTimeout> | undefined
  const guard = new Promise<never>((_, reject) => {
    guardTimer = setTimeout(() => {
      if (!hasMilestone()) {
        emit(LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT)
        reject(
          new AgentStageTimeoutError({
            code: 'post_scaffold_handoff_timeout',
            stage: 'postScaffoldHandoff',
            timeoutMs: POST_SCAFFOLD_HANDOFF_GUARD_MS,
            elapsedMs: POST_SCAFFOLD_HANDOFF_GUARD_MS,
            timeoutLog: LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT,
          })
        )
      }
    }, POST_SCAFFOLD_HANDOFF_GUARD_MS)
  })

  return Promise.race([work(), guard]).finally(() => {
    if (guardTimer) clearTimeout(guardTimer)
  })
}

/**
 * Mandatory handoff after scaffold: refresh disk/index → greenfield plan → generation stage.
 */
export async function runPostScaffoldHandoff(opts: {
  projectId: string
  objective: string
  settings: AppSettings
  scaffoldMeta: ScaffoldHandoffMeta
  skipRescan?: boolean
  repoPathHint?: string
  onStatus?: (message: string) => void
}): Promise<PostScaffoldHandoffResult> {
  const { emit, hasMilestone } = createHandoffEmitter(opts.onStatus)

  const buildFailure = async (
    reason: string,
    partial?: RefreshedWorkspaceState
  ): Promise<PostScaffoldHandoffResult> => {
    const cwd = await resolveRepoCwd(opts.projectId, opts.repoPathHint ?? partial?.repoPath)
    const childTarget = resolveGreenfieldChildProjectTarget(cwd, opts.objective)
    const pkgPath = childTarget
      ? `${childTarget.childRelDir}/package.json`
      : 'package.json'
    const detail = formatScaffoldContinuationFailureDetail({
      scaffoldCreated: opts.scaffoldMeta.scaffoldCreated,
      npmInstallComplete: opts.scaffoldMeta.npmInstallComplete,
      indexRescanned: opts.scaffoldMeta.indexRescanned,
      cwd: childTarget?.childCwd ?? cwd,
      fileCountOnDisk: partial?.fileMap.existingPaths.size ?? 0,
      packageJsonExists: partial?.fileMap.existingPaths.has(pkgPath) ?? false,
      reason,
    })
    emit(detail)
    emit(`${SCAFFOLD_CONTINUATION_FAILED_LOG} reason=${reason.replace(/\s+/g, '_').slice(0, 80)}`)
    return {
      ok: false,
      message: `Post-scaffold handoff failed: ${reason}`,
      suggestedAction:
        'Check folder link and Settings → Rescan index, then retry the agent run.',
      failureDetail: detail,
    }
  }

  try {
    return await handoffGuardRace(async () => {
      let partialRefresh: RefreshedWorkspaceState | undefined
      try {
        emit(POST_SCAFFOLD_CONTINUATION_STARTED_LOG)

        partialRefresh = await runTimedStage({
          stage: 'refreshWorkspaceStateAfterScaffold',
          timeoutMs: REFRESH_TIMEOUT_MS,
          timerStartedLog: LOG_INDEX_TIMEOUT_TIMER_STARTED,
          timeoutLog: LOG_INDEX_TIMEOUT,
          timeoutCode: 'index_timeout',
          onLog: emit,
          run: () =>
            refreshWorkspaceStateAfterScaffold({
              projectId: opts.projectId,
              objective: opts.objective,
              skipRescan: opts.skipRescan,
              onStatus: emit,
            }),
        })
        const refreshed = partialRefresh

        emit(
          `After scaffold: ${refreshed.fileMap.existingPaths.size} file(s) on disk, index=${refreshed.indexedCount}`
        )

        emit(POST_SCAFFOLD_PLAN_REBUILT_LOG)
        emit('planGreenfieldAppWithLlm=started')

        const { plan: rawGreenfieldPlan } = await planGreenfieldAppWithLlm(
          opts.objective,
          opts.settings,
          {
            onLog: emit,
            existingPaths: refreshed.fileMap.existingPaths,
          }
        )
        const greenfieldPlan = applyGreenfieldPlanFileExpansion(
          rawGreenfieldPlan,
          opts.objective,
          emit
        )
        emit(formatGreenfieldPlanLog(greenfieldPlan))

        emit(formatBundleGenerationScheduledLog(greenfieldPlan.files.length))
        emit(POST_SCAFFOLD_GENERATION_STARTED_LOG)

        return { ok: true, refreshed, greenfieldPlan }
      } catch (e) {
        if (
          e instanceof AgentStageTimeoutError &&
          e.code !== 'planning_timeout'
        ) {
          throw e
        }
        const reason = e instanceof Error ? e.message : String(e)
        return buildFailure(reason, partialRefresh)
      }
    }, hasMilestone, emit)
  } catch (e) {
    if (e instanceof AgentStageTimeoutError && e.code === 'post_scaffold_handoff_timeout') {
      const detail = formatScaffoldContinuationFailureDetail({
        scaffoldCreated: opts.scaffoldMeta.scaffoldCreated,
        npmInstallComplete: opts.scaffoldMeta.npmInstallComplete,
        indexRescanned: opts.scaffoldMeta.indexRescanned,
        cwd: await resolveRepoCwd(opts.projectId, opts.repoPathHint),
        fileCountOnDisk: 0,
        packageJsonExists: false,
        reason: LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT,
      })
      emit(`${SCAFFOLD_CONTINUATION_FAILED_LOG} reason=${LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT}`)
      return {
        ok: false,
        message: `Post-scaffold handoff timed out: ${LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT}`,
        suggestedAction: 'Retry the agent run or check Settings → Rescan index.',
        failureDetail: detail,
      }
    }
    const reason = e instanceof Error ? e.message : String(e)
    return buildFailure(reason)
  }
}

/** Records idle planning post-scaffold (30s default). */
export function createPostScaffoldPlanningWatchdog(opts: {
  getActive: () => boolean
  getStatus: () => string
  getLastStageAt: () => number
  touchStage: () => void
  onAbort: (detail: string) => void
  timeoutMs?: number
}): { stop: () => void; touch: () => void } {
  const timeoutMs = opts.timeoutMs ?? 30_000
  const interval = setInterval(() => {
    if (!opts.getActive()) return
    if (opts.getStatus() !== 'planning') return
    if (Date.now() - opts.getLastStageAt() > timeoutMs) {
      opts.onAbort(
        `${POST_SCAFFOLD_HANDOFF_TIMEOUT_CODE} idleMs=${Date.now() - opts.getLastStageAt()}`
      )
    }
  }, 2_000)
  return {
    stop: () => clearInterval(interval),
    touch: opts.touchStage,
  }
}
