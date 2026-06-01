import { describe, expect, it } from 'vitest'
import {
  composerPhaseForRunStatus,
  isActiveAutonomousRun,
  isTerminalRunStatus,
  normalizeRunStatusAfterLoopExit,
} from '@/lib/agent/run-status-sync'

describe('run-status-sync', () => {
  it('treats completed_partial and verification_failed as terminal', () => {
    expect(isTerminalRunStatus('completed_partial')).toBe(true)
    expect(isTerminalRunStatus('verification_failed')).toBe(true)
    expect(isActiveAutonomousRun('completed_partial')).toBe(false)
    expect(isActiveAutonomousRun('verifying')).toBe(true)
  })

  it('maps terminal statuses to composer phases', () => {
    expect(composerPhaseForRunStatus('completed_partial')).toBe('done')
    expect(composerPhaseForRunStatus('verification_failed')).toBe('error')
    expect(composerPhaseForRunStatus('waiting_user')).toBe('review')
  })

  it('normalizes exhausted retrying to failed_needs_user', () => {
    const out = normalizeRunStatusAfterLoopExit('retrying', 3, 3)
    expect(out.status).toBe('failed_needs_user')
    expect(out.error).toMatch(/3 attempt/)
  })

  it('preserves waiting_user when loop exits', () => {
    const out = normalizeRunStatusAfterLoopExit('waiting_user', 2, 3)
    expect(out.status).toBe('waiting_user')
  })
})
