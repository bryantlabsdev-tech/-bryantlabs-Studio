import { beforeEach, describe, expect, it } from 'vitest'
import type { AgentPatch } from '@/types/agent'
import type { AgentSession } from '@/types/agent'
import { createInitialRun } from '@/lib/agent/run-engine'
import {
  applyClearApprovedPatchesToStores,
  clearApprovedPatches,
} from '@/lib/agent/patch-approval-clear'
import {
  getPendingReviewPatches,
  hasPendingApproval,
  shouldShowReviewControls,
} from '@/lib/agent/patch-review'
import { syncComposerFromRun } from '@/lib/agent/composer-sync'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAgentStore } from '@/store/useAgentStore'
import { useComposerStore } from '@/store/useComposerStore'
import { generateId } from '@/lib/utils'

function patch(id: string, path: string): AgentPatch {
  return {
    id,
    path,
    action: 'update',
    content: 'x',
    summary: 'edit',
    reason: 'test',
    kind: 'full_file',
    uncertain: false,
    beforeContent: '',
  }
}

describe('clearApprovedPatches approval loop', () => {
  const sessionId = 'session-approve-test'
  const runId = 'run-approve-test'

  beforeEach(() => {
    useComposerStore.getState().reset()
    useAgentStore.setState({ session: null, selectedPatchId: null, error: null, statusMessage: null })
    useAgentRunStore.setState({
      activeRun: null,
      runs: [],
      paused: false,
      abortRequested: false,
      approvalResolver: null,
      followUpQueue: [],
    })
  })

  it('clears pending patches everywhere and review bar stays hidden after sync', () => {
    const p1 = patch('p1', 'src/App.tsx')
    const p2 = patch('p2', 'src/index.css')
    const patches = [p1, p2]

    const session: AgentSession = {
      id: sessionId,
      projectId: 'project-1',
      title: 'test',
      task: 'test',
      phase: 'patches_ready',
      planApproved: false,
      plan: null,
      patches,
      messages: [],
      suggestedCommands: [],
      appliedAt: null,
      lastBackupBatchId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    useAgentStore.setState({ session })

    const run = {
      ...createInitialRun('task-1', 'project-1', sessionId, 'test'),
      id: runId,
      status: 'waiting_user' as const,
      patches,
      pendingApproval: { stepId: 'apply_patches', message: 'Review 2 files' },
    }
    useAgentRunStore.setState({ activeRun: run })

    useComposerStore.getState().beginPatchReview(patches.map((p) => p.id))

    applyClearApprovedPatchesToStores({
      sessionId,
      runId,
      approvedPatchIds: [p1.id, p2.id],
      resumePhase: 'verifying',
    })

    const ar = useAgentRunStore.getState().activeRun
    const liveSession = useAgentStore.getState().session
    const composer = useComposerStore.getState()

    expect(ar?.patches).toHaveLength(0)
    expect(ar?.pendingApproval).toBeUndefined()
    expect(liveSession?.patches).toHaveLength(0)
    expect(composer.phase).toBe('verifying')

    const pending = getPendingReviewPatches(
      liveSession?.patches ?? [],
      composer.rejectedPatchIds,
      composer.appliedPatchIds
    )
    expect(pending).toHaveLength(0)

    syncComposerFromRun(ar, liveSession?.patches ?? [])

    const waitingForApproval = hasPendingApproval({
      activeRun: ar,
      patches: pending,
      rejectedIds: composer.rejectedPatchIds,
      appliedIds: composer.appliedPatchIds,
    })

    expect(waitingForApproval).toBe(false)
    expect(
      shouldShowReviewControls({
        composer: useComposerStore.getState(),
        patchCount: pending.length,
        externalBusy: false,
        activeRun: ar,
        pendingPatchCount: pending.length,
        waitingForApproval,
      })
    ).toBe(false)
  })

  it('clearApprovedPatches is idempotent when invoked twice', async () => {
    const p1 = patch('p1', 'src/App.tsx')
    const sid = generateId()
    const session: AgentSession = {
      id: sid,
      projectId: 'project-1',
      title: 'test',
      task: 'test',
      phase: 'patches_ready',
      planApproved: false,
      plan: null,
      patches: [p1],
      messages: [],
      suggestedCommands: [],
      appliedAt: null,
      lastBackupBatchId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    useAgentStore.setState({ session })

    const run = {
      ...createInitialRun('task-2', 'project-1', sid, 'test'),
      patches: [p1],
      status: 'waiting_user' as const,
    }
    useAgentRunStore.setState({ activeRun: run })

    await clearApprovedPatches({ sessionId: sid, runId: run.id, approvedPatchIds: [p1.id] })
    const countAfterFirst = useAgentStore.getState().session?.patches.length ?? -1

    await clearApprovedPatches({ sessionId: sid, runId: run.id, approvedPatchIds: [p1.id] })
    const countAfterSecond = useAgentStore.getState().session?.patches.length ?? -1

    expect(countAfterFirst).toBe(0)
    expect(countAfterSecond).toBe(0)
  })
})
