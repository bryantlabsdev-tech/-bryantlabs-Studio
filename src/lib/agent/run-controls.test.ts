import { describe, expect, it } from 'vitest'
import { getRunControlState } from '@/lib/agent/run-controls'
import type { AgentRun } from '@/types/agent-run'

function makeRun(partial: Partial<AgentRun>): AgentRun {
  return {
    id: 'r1',
    taskId: 't1',
    projectId: 'p1',
    sessionId: 's1',
    objective: 'test',
    status: 'running',
    approvalMode: 'auto_safe',
    attemptCount: 1,
    maxAttempts: 3,
    confidence: 60,
    uncertaintyThreshold: 45,
    relatedFiles: [],
    commandsRun: [],
    changedFiles: [],
    appliedEdits: [],
    checkpoints: [],
    retryHistory: [],
    taskMemory: { successfulPatterns: [], rejectedFixes: [], architectureNotes: [], userPreferences: [] },
    reasoningSummary: '',
    executionPlan: [],
    currentStepIndex: 0,
    streamLog: [],
    plan: null,
    patches: [],
    lastDiagnostics: [],
    terminalSnippet: '',
    startedAt: 1,
    updatedAt: 1,
    ...partial,
  }
}

describe('getRunControlState', () => {
  it('hides continue when waiting approval but no pending patches', () => {
    const run = makeRun({
      status: 'waiting_user',
      pendingApproval: { stepId: 'apply_patches', message: 'approve' },
    })
    const state = getRunControlState({ run, paused: false, pendingPatchCount: 0 })
    expect(state.showApprove).toBe(false)
    expect(state.showContinue).toBe(false)
  })

  it('shows continue for paused runs', () => {
    const run = makeRun({ status: 'paused' })
    const state = getRunControlState({ run, paused: true, pendingPatchCount: 0 })
    expect(state.showContinue).toBe(true)
    expect(state.showPause).toBe(false)
    expect(state.showStop).toBe(true)
  })

  it('hides continue for cancelled and completed runs', () => {
    const cancelled = getRunControlState({
      run: makeRun({ status: 'cancelled' }),
      paused: false,
      pendingPatchCount: 0,
    })
    expect(cancelled.showContinue).toBe(false)

    const completed = getRunControlState({
      run: makeRun({ status: 'completed' }),
      paused: false,
      pendingPatchCount: 0,
    })
    expect(completed.showContinue).toBe(false)
    expect(completed.showRun).toBe(true)
  })

  it('only enables rate-limit continue/retry after countdown', () => {
    const now = Date.now()
    const run = makeRun({
      status: 'waiting_user',
      pendingApproval: { stepId: 'cloud_rate_limit', message: 'wait' },
    })
    const blocked = getRunControlState({
      run,
      paused: false,
      pendingPatchCount: 0,
      nowMs: now,
      diagnostics: {
        provider: 'openrouter',
        model: 'm',
        requestStartedAt: now - 1000,
        retryCount: 1,
        backoffAttempt: 1,
        lastErrorKind: 'rate_limited',
        lastErrorMessage: 'rate',
        retryAt: now + 10_000,
        retryAfterSeconds: 10,
        suggestFreeModelSwitch: false,
        nextFreeModelId: null,
        isFreeModel: false,
      },
    })
    expect(blocked.showContinue).toBe(false)
    expect(blocked.showRetry).toBe(false)

    const ready = getRunControlState({
      run,
      paused: false,
      pendingPatchCount: 0,
      nowMs: now + 20_000,
      diagnostics: {
        provider: 'openrouter',
        model: 'm',
        requestStartedAt: now - 1000,
        retryCount: 1,
        backoffAttempt: 1,
        lastErrorKind: 'rate_limited',
        lastErrorMessage: 'rate',
        retryAt: now + 10_000,
        retryAfterSeconds: 10,
        suggestFreeModelSwitch: false,
        nextFreeModelId: null,
        isFreeModel: false,
      },
    })
    expect(ready.showContinue).toBe(true)
    expect(ready.showRetry).toBe(true)
  })
})
