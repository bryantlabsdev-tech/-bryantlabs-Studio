/**
 * Hard timeouts for agent planning / indexing stages (greenfield reliability).
 */

import type { PerformanceTier } from '@/lib/performance/tier'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

export type AgentStageTimeoutCode =
  | 'planning_timeout'
  | 'index_timeout'
  | 'repo_graph_timeout'
  | 'post_scaffold_handoff_timeout'

export const LOG_PLANNING_TIMEOUT_TIMER_STARTED = 'planning_timeout_timer_started'
export const LOG_PLANNING_TIMEOUT = 'planning_timeout'
export const LOG_INDEX_TIMEOUT_TIMER_STARTED = 'index_timeout_timer_started'
export const LOG_INDEX_TIMEOUT = 'index_timeout'
export const LOG_REPO_GRAPH_TIMEOUT_TIMER_STARTED = 'repo_graph_timeout_timer_started'
export const LOG_REPO_GRAPH_TIMEOUT = 'repo_graph_timeout'
export const LOG_POST_SCAFFOLD_HANDOFF_TIMEOUT = 'post_scaffold_handoff_timeout'

/** Per-tier LLM planner chat timeout (single wrapper — do not nest). */
export const PLANNING_CHAT_TIMEOUT_MS_BY_TIER: Record<PerformanceTier, number> = {
  fast: 15_000,
  balanced: 30_000,
  deep: 60_000,
}

export function resolvePlanningChatTimeoutMs(tier?: PerformanceTier): number {
  const t = tier ?? getActiveTierConfig().tier
  return PLANNING_CHAT_TIMEOUT_MS_BY_TIER[t] ?? PLANNING_CHAT_TIMEOUT_MS_BY_TIER.balanced
}

/** @deprecated Use resolvePlanningChatTimeoutMs — balanced tier default. */
export const DEFAULT_PLANNING_CHAT_TIMEOUT_MS = PLANNING_CHAT_TIMEOUT_MS_BY_TIER.balanced
export const DEFAULT_PLANNING_TIMEOUT_MS = PLANNING_CHAT_TIMEOUT_MS_BY_TIER.balanced
export const DEFAULT_INDEX_TIMEOUT_MS = 60_000
export const DEFAULT_REPO_GRAPH_TIMEOUT_MS = 45_000
export const POST_SCAFFOLD_HANDOFF_GUARD_MS = 5_000

export class AgentStageTimeoutError extends Error {
  readonly code: AgentStageTimeoutCode
  readonly stage: string
  readonly timeoutMs: number
  readonly elapsedMs: number

  constructor(opts: {
    code: AgentStageTimeoutCode
    stage: string
    timeoutMs: number
    elapsedMs: number
    timeoutLog: string
  }) {
    const msg = `${opts.timeoutLog} stage=${opts.stage} timeoutMs=${opts.timeoutMs} elapsedMs=${opts.elapsedMs}`
    super(msg)
    this.name = 'AgentStageTimeoutError'
    this.code = opts.code
    this.stage = opts.stage
    this.timeoutMs = opts.timeoutMs
    this.elapsedMs = opts.elapsedMs
  }
}

export function formatStageStartedLog(stage: string): string {
  return `stage=${stage} status=started`
}

export function formatStageSuccessLog(stage: string, elapsedMs: number): string {
  return `stage=${stage} status=success elapsedMs=${elapsedMs}`
}

export function formatStageFailureLog(
  stage: string,
  elapsedMs: number,
  reason: string
): string {
  return `stage=${stage} status=failed elapsedMs=${elapsedMs} reason=${reason.replace(/\s+/g, '_').slice(0, 120)}`
}

export interface TimedStageLogHooks {
  onLog?: (line: string) => void
}

export async function runTimedStage<T>(opts: {
  stage: string
  timeoutMs: number
  timerStartedLog: string
  timeoutLog: string
  timeoutCode: AgentStageTimeoutCode
  onLog?: (line: string) => void
  run: () => Promise<T>
}): Promise<T> {
  const emit = (line: string) => opts.onLog?.(line)
  const startedAt = Date.now()
  emit(opts.timerStartedLog)
  emit(formatStageStartedLog(opts.stage))

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const elapsedMs = Date.now() - startedAt
      emit(opts.timeoutLog)
      emit(formatStageFailureLog(opts.stage, elapsedMs, opts.timeoutLog))
      reject(
        new AgentStageTimeoutError({
          code: opts.timeoutCode,
          stage: opts.stage,
          timeoutMs: opts.timeoutMs,
          elapsedMs,
          timeoutLog: opts.timeoutLog,
        })
      )
    }, opts.timeoutMs)
  })

  try {
    const result = await Promise.race([opts.run(), timeoutPromise])
    clearTimeout(timer)
    const elapsedMs = Date.now() - startedAt
    emit(formatStageSuccessLog(opts.stage, elapsedMs))
    return result
  } catch (e) {
    clearTimeout(timer)
    if (e instanceof AgentStageTimeoutError) throw e
    const elapsedMs = Date.now() - startedAt
    const reason = e instanceof Error ? e.message : String(e)
    emit(formatStageFailureLog(opts.stage, elapsedMs, reason))
    throw e
  }
}

export function isPostScaffoldHandoffMilestone(message: string): boolean {
  return (
    message.includes('refreshWorkspaceState=true') ||
    message.includes('postScaffoldPlanRebuilt=true') ||
    message.includes('planGreenfieldAppWithLlm') ||
    message.includes('bundleGenerationDecision=true') ||
    message.includes('scaffoldContinuationFailed=true')
  )
}

export function formatBundleGenerationScheduledLog(plannedFilesCount: number): string {
  return `bundleGenerationDecision=true routing=one_shot_bundle plannedFilesCount=${plannedFilesCount} reason=post_scaffold_scheduled`
}
