import { describe, expect, it } from 'vitest'
import { shouldSkipComposerVerificationForRun } from '@/lib/agent/patch-review'
import type { AgentRun } from '@/types/agent-run'
import { createInitialRun } from '@/lib/agent/run-engine'

describe('Phase 1 — autonomous verify path', () => {
  it('skips duplicate composer verification when engine waits on patch approval', () => {
    const run: AgentRun = {
      ...createInitialRun('t', 'p', 's', 'obj'),
      status: 'waiting_user',
      pendingApproval: { stepId: 'apply_patches', message: 'Review' },
    }
    expect(shouldSkipComposerVerificationForRun(run)).toBe(true)
  })

  it('runs composer verification for manual review without engine gate', () => {
    const run: AgentRun = {
      ...createInitialRun('t', 'p', 's', 'obj'),
      status: 'waiting_user',
      pendingApproval: undefined,
    }
    expect(shouldSkipComposerVerificationForRun(run)).toBe(false)
  })
})
