/**
 * Phase D — adaptive execution budgets.
 *
 * Static wall-clock / repair-attempt caps kill long builds that are still making
 * progress. This tracks progress snapshots and lets the run engine extend its
 * budget while measurable progress continues, stopping only on:
 *   - success (caller decides),
 *   - a hard cap (absolute ceiling, prevents runaway loops),
 *   - genuine no-progress (errors not shrinking and nothing applied).
 *
 * Pure + deterministic so it is fully unit-testable.
 */

export interface ProgressSnapshot {
  timestamp: number
  /** Remaining blocking error count after this cycle. */
  errorCount: number
  /** Cumulative count of files successfully written/applied. */
  filesApplied: number
}

export interface AdaptiveBudgetConfig {
  baseWallClockMs: number
  hardMaxWallClockMs: number
  baseMaxRepairAttempts: number
  hardMaxRepairAttempts: number
  /** Each measurable-progress cycle grants this much extra wall-clock. */
  extensionMsPerProgress: number
  /** Consecutive no-progress cycles tolerated before stopping. */
  noProgressStopThreshold: number
}

export interface AdaptiveBudgetState {
  config: AdaptiveBudgetConfig
  startedAt: number
  history: ProgressSnapshot[]
  /** Granted extension on top of the base wall-clock. */
  grantedExtensionMs: number
  consecutiveNoProgress: number
}

export interface BudgetDecision {
  /** Effective wall-clock budget (base + granted extensions, capped). */
  effectiveWallClockMs: number
  /** Effective max repair attempts (grows while progress continues). */
  effectiveMaxRepairAttempts: number
  /** Whether the run should stop now. */
  shouldStop: boolean
  stopReason: 'none' | 'hard_cap_time' | 'hard_cap_attempts' | 'no_progress'
  /** Why the budget changed, for logs. */
  reason: 'progress' | 'no_progress' | 'within_base'
  madeProgress: boolean
}

export const DEFAULT_ADAPTIVE_BUDGET: AdaptiveBudgetConfig = {
  baseWallClockMs: 10 * 60 * 1000,
  hardMaxWallClockMs: 30 * 60 * 1000,
  baseMaxRepairAttempts: 3,
  hardMaxRepairAttempts: 12,
  extensionMsPerProgress: 3 * 60 * 1000,
  noProgressStopThreshold: 3,
}

export function createAdaptiveBudget(
  config: Partial<AdaptiveBudgetConfig> = {},
  now: number = Date.now()
): AdaptiveBudgetState {
  return {
    config: { ...DEFAULT_ADAPTIVE_BUDGET, ...config },
    startedAt: now,
    history: [],
    grantedExtensionMs: 0,
    consecutiveNoProgress: 0,
  }
}

/**
 * Measurable progress = blocking errors strictly decreased, OR new files were
 * applied since the previous snapshot. The very first snapshot counts as
 * progress (we just started).
 */
function isProgress(
  prev: ProgressSnapshot | undefined,
  next: ProgressSnapshot
): boolean {
  if (!prev) return true
  if (next.errorCount < prev.errorCount) return true
  if (next.filesApplied > prev.filesApplied) return true
  return false
}

/** Record a progress snapshot and update granted extensions / no-progress streak. */
export function recordProgress(
  state: AdaptiveBudgetState,
  snapshot: ProgressSnapshot
): AdaptiveBudgetState {
  const prev = state.history[state.history.length - 1]
  const progressed = isProgress(prev, snapshot)

  let grantedExtensionMs = state.grantedExtensionMs
  let consecutiveNoProgress = state.consecutiveNoProgress

  if (progressed) {
    consecutiveNoProgress = 0
    // Only extend for *subsequent* progress (not the initial snapshot), and cap
    // to the hard ceiling.
    if (prev) {
      const room =
        state.config.hardMaxWallClockMs -
        state.config.baseWallClockMs -
        grantedExtensionMs
      grantedExtensionMs += Math.max(
        0,
        Math.min(state.config.extensionMsPerProgress, room)
      )
    }
  } else {
    consecutiveNoProgress += 1
  }

  return {
    ...state,
    history: [...state.history, snapshot],
    grantedExtensionMs,
    consecutiveNoProgress,
  }
}

/** Evaluate the current budget decision. */
export function evaluateBudget(
  state: AdaptiveBudgetState,
  now: number = Date.now()
): BudgetDecision {
  const elapsed = now - state.startedAt
  const effectiveWallClockMs = Math.min(
    state.config.hardMaxWallClockMs,
    state.config.baseWallClockMs + state.grantedExtensionMs
  )

  // Repair attempts grow one-per-progress beyond the base, capped to hard max.
  const progressCycles = Math.max(0, state.history.length - 1)
  const effectiveMaxRepairAttempts = Math.min(
    state.config.hardMaxRepairAttempts,
    state.config.baseMaxRepairAttempts +
      Math.min(progressCycles, state.consecutiveNoProgress === 0 ? progressCycles : 0)
  )

  const last = state.history[state.history.length - 1]
  const prev = state.history[state.history.length - 2]
  const madeProgress = isProgress(prev, last ?? { timestamp: now, errorCount: Infinity, filesApplied: 0 })

  let shouldStop = false
  let stopReason: BudgetDecision['stopReason'] = 'none'

  if (elapsed >= state.config.hardMaxWallClockMs) {
    shouldStop = true
    stopReason = 'hard_cap_time'
  } else if (state.consecutiveNoProgress >= state.config.noProgressStopThreshold) {
    shouldStop = true
    stopReason = 'no_progress'
  } else if (elapsed >= effectiveWallClockMs && !madeProgress) {
    // Past the (extended) budget AND not currently progressing → stop.
    shouldStop = true
    stopReason = 'hard_cap_time'
  }

  const reason: BudgetDecision['reason'] =
    state.grantedExtensionMs > 0 ? 'progress' : state.consecutiveNoProgress > 0 ? 'no_progress' : 'within_base'

  return {
    effectiveWallClockMs,
    effectiveMaxRepairAttempts,
    shouldStop,
    stopReason,
    reason,
    madeProgress,
  }
}

export function formatBudgetDecisionLog(decision: BudgetDecision): string {
  return (
    `adaptiveBudget wallClockMs=${decision.effectiveWallClockMs} ` +
    `maxRepairAttempts=${decision.effectiveMaxRepairAttempts} ` +
    `progress=${decision.madeProgress} stop=${decision.shouldStop} ` +
    `reason=${decision.reason}${decision.shouldStop ? ` stopReason=${decision.stopReason}` : ''}`
  )
}
