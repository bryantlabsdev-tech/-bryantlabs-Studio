import { describe, expect, it } from 'vitest'
import { buildCancelledRun } from '@/store/useAgentRunStore'
import type { AgentRun } from '@/types/agent-run'

describe('buildCancelledRun', () => {
  it('marks run cancelled and appends stop message', () => {
    const run = {
      id: 'r1',
      taskId: 't1',
      projectId: 'p1',
      sessionId: 's1',
      objective: 'test',
      status: 'running',
      approvalMode: 'auto_safe',
      attemptCount: 1,
      maxAttempts: 3,
      confidence: 70,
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
      pendingApproval: { stepId: 'apply_patches', message: 'approve' },
      error: 'err',
    } as AgentRun

    const stopped = buildCancelledRun(run)
    expect(stopped.status).toBe('cancelled')
    expect(stopped.pendingApproval).toBeUndefined()
    expect(stopped.error).toBeUndefined()
    expect(stopped.streamLog[stopped.streamLog.length - 1]?.message).toBe('Run stopped by user.')
  })
})
