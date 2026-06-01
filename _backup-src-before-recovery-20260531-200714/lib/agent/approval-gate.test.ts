import { describe, expect, it, vi } from 'vitest'
import type { AgentRun } from '@/types/agent-run'
import { gateOnUserApproval } from '@/lib/agent/approval-gate'

describe('gateOnUserApproval', () => {
  it('pushes waiting_user and resolves via waitForApproval', async () => {
    const push = vi.fn(async () => {})
    const waitForApproval = vi.fn(async () => true)

    const ok = await gateOnUserApproval(
      { waitForApproval },
      push,
      'apply_patches',
      'Review 2 files',
      { patches: [] }
    )

    expect(ok).toBe(true)
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'waiting_user',
        pendingApproval: { stepId: 'apply_patches', message: 'Review 2 files' },
      }),
      'waiting_user'
    )
    expect(waitForApproval).toHaveBeenCalledWith('Review 2 files')
  })

  it('returns false when no waitForApproval hook', async () => {
    const push = vi.fn(async () => {})
    const ok = await gateOnUserApproval({} as never, push, 'retry', 'Retry?')
    expect(ok).toBe(false)
    expect(push).toHaveBeenCalled()
  })

  it('forwards partial run fields', async () => {
    const push = vi.fn(async (_partial: Partial<AgentRun>) => {})
    await gateOnUserApproval(
      { waitForApproval: async () => false },
      push,
      'low_confidence',
      'Low confidence',
      { confidence: 42 }
    )
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ confidence: 42 }),
      'waiting_user'
    )
  })
})
