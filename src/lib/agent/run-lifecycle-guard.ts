import type { AgentRunStatus } from '@/types/agent-run'
import type { PerformanceTier } from '@/lib/performance/tier'
import { resolvePlanningChatTimeoutMs } from '@/lib/agent/agent-stage-timeout'
import {
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_CODE,
} from '@/lib/agent/provider-failure-classification'
import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'

export type RunLifecyclePhase = 'planning' | 'generation' | 'build_verify' | 'idle'

export type RunStopReason =
  | 'run_timeout'
  | 'run_no_progress_timeout'
  | 'repeated_failure'
  | 'provider_unavailable'
  | 'generation_failed'
  | 'build_failed'
  | 'verification_failed'

/** Legacy floor; actual planning limit uses {@link resolvePlanningNoProgressMs}. */
export const NO_PROGRESS_PLANNING_MS = 45_000
export const NO_PROGRESS_PLANNING_BUFFER_MS = 25_000
export const NO_PROGRESS_GENERATION_MS = 90_000
export const NO_PROGRESS_BUILD_VERIFY_MS = 60_000

/** Must exceed tier planning chat timeout + deterministic fallback work. */
export function resolvePlanningNoProgressMs(tier?: PerformanceTier): number {
  return (
    resolvePlanningChatTimeoutMs(tier) + NO_PROGRESS_PLANNING_BUFFER_MS
  )
}

const MEANINGFUL_PROGRESS_PATTERNS: RegExp[] = [
  /scaffold(Created|Template|Skipped|continu)/i,
  /refreshWorkspaceState=true/i,
  /postScaffold(PlanRebuilt|GenerationStarted|Continuation)/i,
  /planGreenfieldAppWithLlm/i,
  /bundleGenerationDecision=true/i,
  /\bbundle generation\b/i,
  /greenfield-planner/i,
  /planReady=true/i,
  /fallback=deterministic_greenfield_plan/i,
  /dynamicHeuristicPlanner=true/i,
  /postScaffoldPlanRebuilt=true/i,
  /Plan ready:/i,
  /agent_plan_ready/i,
  /generatingRawFile=|appliedFile=|markPatchesApplied/i,
  /file applied|Preview updated/i,
  /\btsc\b|npx tsc/i,
  /npm run build|greenfieldBuildPipeline=(passed|mandatory)/i,
  /preview_ready|Preview updated|dev server/i,
  /Outcome verified|greenfieldOutcomeGate=passed/i,
  /verif(y|ication)/i,
  /repair|Repaired TS/i,
  /meaningfulProgress /i,
]

const DUPLICATE_IGNORE = new Set([
  'Planning implementation (model)…',
])

export interface RunLifecycleGuardOptions {
  runId: string
  startedAt: number
  wallClockMs: number
  onLog: (line: string) => void
  /** Defaults to {@link resolvePlanningNoProgressMs} for active performance tier. */
  planningNoProgressMs?: number
}

export interface RunLifecycleCheckContext {
  status: AgentRunStatus
  plannedPaths?: string[]
  appliedPaths?: string[]
  providersTried?: string[]
  lastError?: string
}

export interface RunStopDecision {
  reason: RunStopReason
  currentStage: string
  lastSuccessfulStage: string
  elapsedMs: number
  repeatedFailureSignature?: string
  suggestedAction: string
  detail: string
}

export class RunLifecycleGuard {
  readonly runId: string
  readonly startedAt: number
  readonly wallClockMs: number
  private readonly onLog: (line: string) => void
  private readonly planningNoProgressMs: number

  private phase: RunLifecyclePhase = 'planning'
  private lastProgressAt: number
  private lastLogNormalized = ''
  private lastSuccessfulStage = 'run_started'
  private currentStage = 'planning'
  private readonly failureCounts = new Map<string, number>()

  constructor(opts: RunLifecycleGuardOptions) {
    if (!opts.onLog) {
      throw new Error('RunLifecycleGuard initialized before logger creation')
    }
    this.runId = opts.runId
    this.startedAt = opts.startedAt
    this.wallClockMs = opts.wallClockMs
    this.onLog = opts.onLog
    this.planningNoProgressMs =
      opts.planningNoProgressMs ?? resolvePlanningNoProgressMs()
    this.lastProgressAt = opts.startedAt
    this.onLog(`runTimeoutStarted=true timeoutMs=${opts.wallClockMs}`)
    this.onLog(
      `noProgressWatchdogStarted=true planningMs=${this.planningNoProgressMs} generationMs=${NO_PROGRESS_GENERATION_MS} buildVerifyMs=${NO_PROGRESS_BUILD_VERIFY_MS}`
    )
    this.noteMeaningfulProgress('run_started', 'run_started')
  }

  setPhase(phase: RunLifecyclePhase, stage?: string): void {
    this.phase = phase
    if (stage) this.currentStage = stage
  }

  setPhaseFromStatus(status: AgentRunStatus): void {
    this.currentStage = status
    this.phase = phaseFromRunStatus(status)
  }

  /** Returns true if this log counted as meaningful progress. */
  noteLog(message: string): boolean {
    const trimmed = message.trim()
    if (!trimmed || DUPLICATE_IGNORE.has(trimmed)) return false
    if (trimmed === this.lastLogNormalized) return false
    this.lastLogNormalized = trimmed

    const stage = detectStageFromLog(trimmed)
    if (stage) this.currentStage = stage

    if (!isMeaningfulProgressLog(trimmed)) return false
    return this.noteMeaningfulProgress(stage ?? this.currentStage, trimmed)
  }

  noteMeaningfulProgress(stage: string, logHint?: string): boolean {
    this.lastProgressAt = Date.now()
    this.lastSuccessfulStage = stage
    this.currentStage = stage
    const hint = logHint ? ` hint=${logHint.slice(0, 80).replace(/\s+/g, '_')}` : ''
    this.onLog(`meaningfulProgress stage=${stage}${hint}`)
    return true
  }

  recordFailureSignature(signature: string): {
    count: number
    shouldStop: boolean
  } {
    const key = signature.trim().slice(0, 240)
    if (!key) return { count: 0, shouldStop: false }
    const count = (this.failureCounts.get(key) ?? 0) + 1
    this.failureCounts.set(key, count)
    if (count >= 2) {
      this.onLog(`repeatedFailureSignature=${key.slice(0, 120)}`)
    }
    return { count, shouldStop: count >= 2 }
  }

  evaluate(ctx: RunLifecycleCheckContext): RunStopDecision | null {
    const elapsedMs = Date.now() - this.startedAt
    if (elapsedMs >= this.wallClockMs) {
      return this.buildStop('run_timeout', ctx, elapsedMs, {
        suggestedAction:
          'Run exceeded the tier time limit. Retry with a smaller scope, Standard/Extended tier, or fix the blocking error first.',
      })
    }

    const noProgressMs = this.noProgressLimitForPhase(this.phase)
    const idleMs = Date.now() - this.lastProgressAt
    if (
      this.phase !== 'idle' &&
      !isWaitingForUserStatus(ctx.status) &&
      idleMs >= noProgressMs
    ) {
      return this.buildStop('run_no_progress_timeout', ctx, elapsedMs, {
        detail: `no_progress_ms=${idleMs} phase=${this.phase} limitMs=${noProgressMs}`,
        suggestedAction:
          'No meaningful progress in this phase. Check Ollama/cloud provider, open the linked folder, and retry.',
      })
    }

    return null
  }

  evaluateRepeatedFailure(
    signature: string,
    ctx: RunLifecycleCheckContext,
    _category: RunStopReason = 'repeated_failure'
  ): RunStopDecision | null {
    const { shouldStop } = this.recordFailureSignature(signature)
    if (!shouldStop) return null
    const elapsedMs = Date.now() - this.startedAt
    return this.buildStop('repeated_failure', ctx, elapsedMs, {
      repeatedFailureSignature: signature.slice(0, 120),
      suggestedAction:
        'The same failure repeated twice. Fix the root cause (provider, build, or verification) before retrying.',
    })
  }

  formatFailureSummary(stop: RunStopDecision, ctx: RunLifecycleCheckContext): string {
    const planned =
      ctx.plannedPaths?.length != null
        ? String(ctx.plannedPaths.length)
        : 'unknown'
    const applied =
      ctx.appliedPaths?.length != null
        ? String(ctx.appliedPaths.length)
        : 'unknown'
    const providers = ctx.providersTried?.join(',') || 'none'
    const lastErr = (ctx.lastError ?? stop.detail).slice(0, 400)

    return [
      'Status: failed',
      '',
      'Failure reason:',
      `- ${stop.reason}`,
      '',
      `Last successful stage: ${stop.lastSuccessfulStage}`,
      `Current stage: ${stop.currentStage}`,
      `Elapsed: ${Math.round(stop.elapsedMs / 1000)}s`,
      `Files planned: ${planned}`,
      `Files applied: ${applied}`,
      `Providers tried: ${providers}`,
      `Last error: ${lastErr}`,
      stop.repeatedFailureSignature
        ? `Repeated failure: ${stop.repeatedFailureSignature}`
        : '',
      '',
      'Suggested next action:',
      stop.suggestedAction,
    ]
      .filter(Boolean)
      .join('\n')
  }

  logRunStopped(stop: RunStopDecision): void {
    this.onLog(
      `runStopped reason=${stop.reason} elapsedMs=${stop.elapsedMs} stage=${stop.currentStage}`
    )
  }

  private noProgressLimitForPhase(phase: RunLifecyclePhase): number {
    switch (phase) {
      case 'planning':
        return this.planningNoProgressMs
      case 'generation':
        return NO_PROGRESS_GENERATION_MS
      case 'build_verify':
        return NO_PROGRESS_BUILD_VERIFY_MS
      default:
        return NO_PROGRESS_GENERATION_MS
    }
  }

  private buildStop(
    reason: RunStopReason,
    _ctx: RunLifecycleCheckContext,
    elapsedMs: number,
    extra: {
      detail?: string
      suggestedAction: string
      repeatedFailureSignature?: string
    }
  ): RunStopDecision {
    return {
      reason,
      currentStage: this.currentStage,
      lastSuccessfulStage: this.lastSuccessfulStage,
      elapsedMs,
      repeatedFailureSignature: extra.repeatedFailureSignature,
      suggestedAction: extra.suggestedAction,
      detail: extra.detail ?? reason,
    }
  }
}

export function phaseFromRunStatus(status: AgentRunStatus): RunLifecyclePhase {
  switch (status) {
    case 'planning':
    case 'reading_files':
      return 'planning'
    case 'editing':
    case 'applying':
    case 'running':
    case 'retrying':
    case 'partial_applied':
      return 'generation'
    case 'verifying':
    case 'starting_server':
    case 'preview_ready':
    case 'installing':
    case 'fixing_errors':
      return 'build_verify'
    default:
      return 'idle'
  }
}

export function isMeaningfulProgressLog(message: string): boolean {
  return MEANINGFUL_PROGRESS_PATTERNS.some((re) => re.test(message))
}

export function detectStageFromLog(message: string): string | null {
  if (/scaffoldCreated=true/i.test(message)) return 'scaffold_completed'
  if (/refreshWorkspaceState=true/i.test(message)) return 'index_refreshed'
  if (/postScaffoldPlanRebuilt=true/i.test(message)) return 'planner_rebuilt'
  if (/planGreenfieldAppWithLlm/i.test(message)) return 'llm_planner'
  if (/bundleGenerationDecision=true/i.test(message)) return 'bundle_generation'
  if (/generatingRawFile=|broad-ui-bundle/i.test(message)) return 'generation'
  if (/appliedFile=|file applied/i.test(message)) return 'file_applied'
  if (/\btsc\b|npx tsc/i.test(message)) return 'tsc'
  if (/greenfieldBuildPipeline=passed|npm run build/i.test(message)) return 'build'
  if (/preview_ready|Preview updated/i.test(message)) return 'preview'
  if (/Outcome verified|greenfieldOutcomeGate=passed/i.test(message)) return 'verification'
  if (/repair|Repaired TS/i.test(message)) return 'repair'
  if (/Plan ready:/i.test(message) || /planReady=true/i.test(message)) {
    return 'plan_ready'
  }
  return null
}

/** @deprecated Use {@link resolvePlanningNoProgressMs} or guard instance limit. */
export function noProgressLimitForPhase(phase: RunLifecyclePhase): number {
  switch (phase) {
    case 'planning':
      return resolvePlanningNoProgressMs()
    case 'generation':
      return NO_PROGRESS_GENERATION_MS
    case 'build_verify':
      return NO_PROGRESS_BUILD_VERIFY_MS
    default:
      return NO_PROGRESS_GENERATION_MS
  }
}

export function isWaitingForUserStatus(status: AgentRunStatus): boolean {
  return (
    status === 'waiting_user' ||
    status === 'paused' ||
    status === 'failed_needs_user'
  )
}

/** Map provider/generation errors to run stop reason category. */
export function runStopReasonFromFailureCode(code: string): RunStopReason {
  if (
    code === OLLAMA_NOT_RUNNING_CODE ||
    code === OLLAMA_UNSTABLE_CODE ||
    code === OLLAMA_UNSTABLE_SINGLE_FILE_CODE
  ) {
    return 'provider_unavailable'
  }
  if (code.includes('generation_failed') || code.includes('bundle_parse')) {
    return 'generation_failed'
  }
  if (code.includes('build') || code === LOCAL_GENERATION_TIMEOUT_CODE) {
    return 'build_failed'
  }
  if (code.includes('verification') || code.includes('Outcome')) {
    return 'verification_failed'
  }
  return 'generation_failed'
}

export function createRunLifecycleGuard(
  opts: RunLifecycleGuardOptions
): RunLifecycleGuard {
  if (!opts.onLog) {
    throw new Error('RunLifecycleGuard initialized before logger creation')
  }
  return new RunLifecycleGuard(opts)
}
