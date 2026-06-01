import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  RunLifecycleGuard,
  NO_PROGRESS_PLANNING_MS,
  NO_PROGRESS_GENERATION_MS,
  isMeaningfulProgressLog,
  resolvePlanningNoProgressMs,
} from '@/lib/agent/run-lifecycle-guard'
import type { AgentRunStatus } from '@/types/agent-run'

function makeGuard(opts?: {
  wallClockMs?: number
  startedAt?: number
  onLog?: (line: string) => void
  planningNoProgressMs?: number
}) {
  const logs: string[] = []
  const guard = new RunLifecycleGuard({
    runId: 'run-1',
    startedAt: opts?.startedAt ?? Date.now(),
    wallClockMs: opts?.wallClockMs ?? 60_000,
    planningNoProgressMs: opts?.planningNoProgressMs,
    onLog: opts?.onLog ?? ((line) => logs.push(line)),
  })
  return { guard, logs }
}

const ctx = (status: AgentRunStatus = 'planning') => ({
  status,
  plannedPaths: ['src/App.tsx'],
  appliedPaths: [],
  providersTried: ['ollama'],
  lastError: 'test error',
})

describe('run-lifecycle-guard', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stops after total wall-clock timeout', () => {
    const startedAt = Date.now()
    const { guard } = makeGuard({ wallClockMs: 5_000, startedAt })
    vi.advanceTimersByTime(5_001)
    const stop = guard.evaluate(ctx('editing'))
    expect(stop?.reason).toBe('run_timeout')
    expect(stop?.elapsedMs).toBeGreaterThanOrEqual(5_000)
  })

  it('resolvePlanningNoProgressMs allows deep-tier 60s planner + fallback', () => {
    expect(resolvePlanningNoProgressMs('deep')).toBe(85_000)
    expect(resolvePlanningNoProgressMs('balanced')).toBe(55_000)
  })

  it('stops after no-progress timeout in planning phase', () => {
    const startedAt = Date.now()
    const { guard, logs } = makeGuard({
      startedAt,
      planningNoProgressMs: NO_PROGRESS_PLANNING_MS,
    })
    guard.setPhase('planning', 'planning')
    vi.advanceTimersByTime(NO_PROGRESS_PLANNING_MS + 1)
    const stop = guard.evaluate(ctx('planning'))
    expect(stop?.reason).toBe('run_no_progress_timeout')
    expect(logs.some((l) => l.includes('noProgressWatchdogStarted=true'))).toBe(true)
  })

  it('uses longer no-progress limit during generation', () => {
    const startedAt = Date.now()
    const { guard } = makeGuard({
      startedAt,
      wallClockMs: 600_000,
      planningNoProgressMs: NO_PROGRESS_PLANNING_MS,
    })
    guard.setPhase('generation', 'editing')
    vi.advanceTimersByTime(NO_PROGRESS_PLANNING_MS + 1)
    expect(guard.evaluate(ctx('editing'))).toBeNull()
    vi.advanceTimersByTime(NO_PROGRESS_GENERATION_MS - NO_PROGRESS_PLANNING_MS)
    expect(guard.evaluate(ctx('editing'))?.reason).toBe('run_no_progress_timeout')
  })

  it('duplicate logs do not reset no-progress timer', () => {
    const startedAt = Date.now()
    const { guard } = makeGuard({
      startedAt,
      planningNoProgressMs: NO_PROGRESS_PLANNING_MS,
    })
    guard.setPhase('planning', 'planning')
    guard.noteLog('Plan ready: summary')
    vi.advanceTimersByTime(20_000)
    guard.noteLog('Plan ready: summary')
    vi.advanceTimersByTime(NO_PROGRESS_PLANNING_MS - 20_000 + 1)
    expect(guard.evaluate(ctx('planning'))?.reason).toBe('run_no_progress_timeout')
  })

  it('repeated same failure stops after 2 attempts', () => {
    const { guard, logs } = makeGuard()
    const sig = 'provider:ollama_not_running'
    expect(guard.recordFailureSignature(sig).shouldStop).toBe(false)
    const stop = guard.evaluateRepeatedFailure(sig, ctx(), 'provider_unavailable')
    expect(stop?.reason).toBe('repeated_failure')
    expect(logs.some((l) => l.startsWith('repeatedFailureSignature='))).toBe(true)
  })

  it('failure summary includes last stage and suggested fix', () => {
    const startedAt = Date.now()
    const { guard } = makeGuard({ startedAt, wallClockMs: 600_000 })
    guard.noteMeaningfulProgress('plan_ready')
    guard.setPhase('generation', 'editing')
    vi.advanceTimersByTime(NO_PROGRESS_GENERATION_MS + 1)
    const noProg = guard.evaluate(ctx('editing'))!
    const summary = guard.formatFailureSummary(noProg, {
      status: 'editing',
      plannedPaths: ['a.ts', 'b.ts'],
      appliedPaths: ['a.ts'],
      providersTried: ['openrouter'],
      lastError: 'timeout',
    })
    expect(summary).toContain('Status: failed')
    expect(summary).toContain('run_no_progress_timeout')
    expect(summary).toContain('Last successful stage: plan_ready')
    expect(summary).toContain('Suggested next action:')
  })

  it('does not count non-meaningful logs as progress', () => {
    expect(isMeaningfulProgressLog('Still working…')).toBe(false)
    expect(isMeaningfulProgressLog('Plan ready: ok')).toBe(true)
    expect(isMeaningfulProgressLog('planReady=true')).toBe(true)
    expect(
      isMeaningfulProgressLog(
        'llmPlannerUsed=false fallback=deterministic_greenfield_plan'
      )
    ).toBe(true)
  })

  it('waits while waiting_user without no-progress stop', () => {
    const startedAt = Date.now()
    const { guard } = makeGuard({
      startedAt,
      planningNoProgressMs: NO_PROGRESS_PLANNING_MS,
    })
    guard.setPhase('planning', 'waiting')
    vi.advanceTimersByTime(NO_PROGRESS_PLANNING_MS + 5_000)
    expect(guard.evaluate(ctx('waiting_user'))).toBeNull()
  })
})
