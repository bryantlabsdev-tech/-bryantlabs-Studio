import React from 'react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ComposerReviewBar } from '@/components/agent/composer/ComposerReviewBar'
import { createInitialRun } from '@/lib/agent/run-engine'
import type { AgentPatch } from '@/types/agent'
import type { AgentRun } from '@/types/agent-run'

function noop() {}

const mockRun: AgentRun = {
  ...createInitialRun('task-1', 'project-1', 'session-1', 'test review'),
  status: 'waiting_user',
  pendingApproval: { stepId: 'apply_patches', message: 'Review changes' },
}

vi.mock('@/store/useAgentRunStore', () => ({
  useAgentRunStore: (selector: (s: { activeRun: AgentRun | null; rollbackCheckpoint: () => void }) => unknown) =>
    selector({
      activeRun: mockRun,
      rollbackCheckpoint: async () => {},
    }),
}))

vi.mock('@/store/useComposerStore', () => ({
  useComposerStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      phase: 'review',
      rejectedPatchIds: [],
      appliedPatchIds: [],
      isApplying: false,
      pendingPatchGeneration: false,
      pendingVerification: false,
      isStreaming: false,
      runSource: 'autonomous',
    }),
}))

describe('ComposerReviewBar', () => {
  beforeEach(() => {
    mockRun.status = 'waiting_user'
    mockRun.pendingApproval = { stepId: 'apply_patches', message: 'Review changes' }
  })

  it('shows Unknown confidence when metadata is missing and patches are pending', () => {
    const patchWithoutConfidence: AgentPatch = {
      id: 'p-1',
      path: 'src/App.tsx',
      action: 'update',
      summary: '',
      reason: 'test',
      kind: 'full_file',
      content: 'export const x = 1',
      uncertain: false,
      beforeContent: null,
    }

    const html = renderToStaticMarkup(
      React.createElement(ComposerReviewBar, {
        patches: [patchWithoutConfidence],
        projectId: 'project-1',
        busy: false,
        onApplyAll: noop,
        onApplyOne: noop,
        onRejectAll: noop,
        onRejectOne: noop,
        onContinueRun: noop,
        onRejectRun: noop,
        onOpenDiff: noop,
      })
    )

    expect(html).toContain('Approval required')
    expect(html).toContain('Unknown confidence')
    expect(html).toContain('Approve all')
  })

  it('hides approval bar when failed with zero pending patches', () => {
    mockRun.status = 'failed_needs_user'
    mockRun.pendingApproval = undefined
    mockRun.error = 'Retries exhausted'

    const html = renderToStaticMarkup(
      React.createElement(ComposerReviewBar, {
        patches: [],
        projectId: 'project-1',
        busy: false,
        onApplyAll: noop,
        onApplyOne: noop,
        onRejectAll: noop,
        onRejectOne: noop,
        onContinueRun: noop,
        onRejectRun: noop,
        onOpenDiff: noop,
      })
    )

    expect(html).toContain('Needs your help')
    expect(html).not.toContain('0 files pending')
    expect(html).not.toContain('Approve all')
  })
})
