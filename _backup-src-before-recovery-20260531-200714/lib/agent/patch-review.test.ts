import { describe, expect, it } from 'vitest'
import type { AgentPatch } from '@/types/agent'
import type { AgentRun } from '@/types/agent-run'
import {
  hasPendingApproval,
  isRunEscalation,
  mergeAgentPatches,
  shouldShowEscalationControls,
  shouldShowReviewControls,
} from '@/lib/agent/patch-review'

function patch(id: string): AgentPatch {
  return {
    id,
    path: `src/${id}.tsx`,
    action: 'update',
    content: 'export {}',
    summary: 'test',
    reason: 'test',
    kind: 'full_file',
    uncertain: false,
    beforeContent: '',
  }
}

function run(partial: Partial<AgentRun>): AgentRun {
  return {
    id: 'run-1',
    taskId: 't1',
    projectId: 'p1',
    sessionId: 's1',
    objective: 'test',
    status: 'waiting_user',
    approvalMode: 'review_first',
    attemptCount: 3,
    maxAttempts: 3,
    confidence: 60,
    uncertaintyThreshold: 45,
    relatedFiles: [],
    commandsRun: [],
    appliedEdits: [],
    checkpoints: [],
    retryHistory: [],
    taskMemory: {
      successfulPatterns: [],
      rejectedFixes: [],
      architectureNotes: [],
      userPreferences: [],
    },
    reasoningSummary: '',
    executionPlan: [],
    currentStepIndex: 0,
    streamLog: [],
    plan: null,
    patches: [],
    lastDiagnostics: [],
    terminalSnippet: '',
    startedAt: Date.now(),
    updatedAt: Date.now(),
    ...partial,
  }
}

const ctx = (partial: {
  activeRun: AgentRun | null
  patches?: AgentPatch[]
  rejectedIds?: string[]
  appliedIds?: string[]
}) => ({
  activeRun: partial.activeRun,
  patches: partial.patches ?? partial.activeRun?.patches ?? [],
  rejectedIds: partial.rejectedIds ?? [],
  appliedIds: partial.appliedIds ?? [],
})

describe('mergeAgentPatches', () => {
  it('prefers run patches on id conflict', () => {
    const session = [patch('a')]
    const runPatches = [{ ...patch('a'), summary: 'from run' }]
    const merged = mergeAgentPatches(session, runPatches)
    expect(merged).toHaveLength(1)
    expect(merged[0]?.summary).toBe('from run')
  })
})

describe('hasPendingApproval', () => {
  it('is false without pendingApproval', () => {
    expect(
      hasPendingApproval(
        ctx({ activeRun: run({ pendingApproval: undefined }), patches: [patch('a')] })
      )
    ).toBe(false)
  })

  it('is true for apply_patches when patches exist', () => {
    expect(
      hasPendingApproval(
        ctx({
          activeRun: run({
            pendingApproval: { stepId: 'apply_patches', message: 'review' },
          }),
          patches: [patch('a')],
        })
      )
    ).toBe(true)
  })

  it('is false for apply_patches when all patches are already applied', () => {
    expect(
      hasPendingApproval(
        ctx({
          activeRun: run({
            pendingApproval: { stepId: 'apply_patches', message: 'review' },
          }),
          patches: [patch('a'), patch('b')],
          appliedIds: ['a', 'b'],
        })
      )
    ).toBe(false)
  })

  it('is false for retry gate without patches (strict guard)', () => {
    expect(
      hasPendingApproval(
        ctx({
          activeRun: run({
            pendingApproval: { stepId: 'retry', message: 'retry?' },
          }),
          patches: [],
        })
      )
    ).toBe(false)
  })

  it('is false on failed_needs_user even with pendingApproval stale', () => {
    expect(
      hasPendingApproval(
        ctx({
          activeRun: run({
            status: 'failed_needs_user',
            pendingApproval: { stepId: 'apply_patches', message: 'stale' },
          }),
          patches: [patch('a')],
        })
      )
    ).toBe(false)
  })
})

describe('isRunEscalation / approval display', () => {
  it('1. retries exhausted + 0 patches → escalation, no patch approval', () => {
    const activeRun = run({
      status: 'failed_needs_user',
      attemptCount: 3,
      maxAttempts: 3,
      error: 'Automatic retries exhausted.',
      pendingApproval: undefined,
      patches: [],
    })
    const c = ctx({ activeRun, patches: [] })

    expect(hasPendingApproval(c)).toBe(false)
    expect(isRunEscalation(c)).toBe(true)
    expect(shouldShowEscalationControls(c)).toBe(true)
    expect(
      shouldShowReviewControls({
        composer: { phase: 'error' } as never,
        patchCount: 0,
        externalBusy: false,
        activeRun,
        pendingPatchCount: 0,
        waitingForApproval: false,
      })
    ).toBe(false)
  })

  it('2. escalation state (edit validation failed)', () => {
    const activeRun = run({
      status: 'failed_needs_user',
      error: 'Edit validation failed — fix manually or send a follow-up.',
      patches: [],
    })
    const c = ctx({ activeRun })

    expect(isRunEscalation(c)).toBe(true)
    expect(hasPendingApproval(c)).toBe(false)
    expect(shouldShowReviewControls({
      composer: { phase: 'error' } as never,
      patchCount: 0,
      externalBusy: false,
      activeRun,
      pendingPatchCount: 0,
      waitingForApproval: false,
    })).toBe(false)
  })

  it('3. failed rewrite with no pending patches', () => {
    const activeRun = run({
      status: 'failed_needs_user',
      error: 'Model failed to return valid tool JSON',
      patches: [],
      pendingApproval: { stepId: 'edit_escalation', message: 'stale gate' },
    })
    const c = ctx({ activeRun })

    expect(hasPendingApproval(c)).toBe(false)
    expect(isRunEscalation(c)).toBe(true)
  })

  it('4. review-first + no patches → no approval bar', () => {
    const activeRun = run({
      status: 'waiting_user',
      approvalMode: 'review_first',
      pendingApproval: { stepId: 'apply_patches', message: 'Review 0 files' },
      patches: [],
    })
    const c = ctx({ activeRun })

    expect(hasPendingApproval(c)).toBe(false)
    expect(
      shouldShowReviewControls({
        composer: { phase: 'review' } as never,
        patchCount: 0,
        externalBusy: false,
        activeRun,
        pendingPatchCount: 0,
        waitingForApproval: false,
      })
    ).toBe(false)
  })

  it('shows review controls when review-first has pending patches', () => {
    const activeRun = run({
      pendingApproval: { stepId: 'apply_patches', message: 'Review 1 file' },
      patches: [patch('a')],
    })
    const c = ctx({ activeRun, patches: [patch('a')] })

    expect(hasPendingApproval(c)).toBe(true)
    expect(
      shouldShowReviewControls({
        composer: { phase: 'review', isApplying: false, pendingPatchGeneration: false, pendingVerification: false, isStreaming: false } as never,
        patchCount: 1,
        externalBusy: false,
        activeRun,
        pendingPatchCount: 1,
        waitingForApproval: true,
      })
    ).toBe(true)
  })

  it('retry gate with 0 patches uses escalation footer not patch approval', () => {
    const activeRun = run({
      pendingApproval: { stepId: 'retry', message: 'Retry after failure?' },
      patches: [],
    })
    const c = ctx({ activeRun })

    expect(hasPendingApproval(c)).toBe(false)
    expect(isRunEscalation(c)).toBe(true)
    expect(
      shouldShowReviewControls({
        composer: { phase: 'running' } as never,
        patchCount: 0,
        externalBusy: false,
        activeRun,
        pendingPatchCount: 0,
        waitingForApproval: false,
      })
    ).toBe(false)
    expect(shouldShowEscalationControls(c)).toBe(true)
  })
})
