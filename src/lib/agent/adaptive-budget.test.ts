import { describe, expect, it } from 'vitest'
import {
  createAdaptiveBudget,
  evaluateBudget,
  recordProgress,
} from '@/lib/agent/adaptive-budget'

const CONFIG = {
  baseWallClockMs: 1000,
  hardMaxWallClockMs: 5000,
  baseMaxRepairAttempts: 2,
  hardMaxRepairAttempts: 8,
  extensionMsPerProgress: 1000,
  noProgressStopThreshold: 3,
}

describe('adaptive budget', () => {
  it('extends the wall-clock budget while errors keep decreasing', () => {
    let s = createAdaptiveBudget(CONFIG, 0)
    s = recordProgress(s, { timestamp: 0, errorCount: 10, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 100, errorCount: 7, filesApplied: 1 })
    s = recordProgress(s, { timestamp: 200, errorCount: 4, filesApplied: 2 })

    const decision = evaluateBudget(s, 300)
    // base 1000 + 2 progress extensions of 1000 = 3000
    expect(decision.effectiveWallClockMs).toBe(3000)
    expect(decision.shouldStop).toBe(false)
    expect(decision.effectiveMaxRepairAttempts).toBeGreaterThan(CONFIG.baseMaxRepairAttempts)
  })

  it('does not extend past the hard wall-clock cap', () => {
    let s = createAdaptiveBudget(CONFIG, 0)
    s = recordProgress(s, { timestamp: 0, errorCount: 100, filesApplied: 0 })
    for (let i = 1; i <= 20; i++) {
      s = recordProgress(s, { timestamp: i * 10, errorCount: 100 - i, filesApplied: i })
    }
    const decision = evaluateBudget(s, 250)
    expect(decision.effectiveWallClockMs).toBe(CONFIG.hardMaxWallClockMs)
  })

  it('stops on sustained no-progress', () => {
    let s = createAdaptiveBudget(CONFIG, 0)
    s = recordProgress(s, { timestamp: 0, errorCount: 5, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 10, errorCount: 5, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 20, errorCount: 5, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 30, errorCount: 5, filesApplied: 0 })
    const decision = evaluateBudget(s, 40)
    expect(decision.shouldStop).toBe(true)
    expect(decision.stopReason).toBe('no_progress')
  })

  it('does not kill a successful repair loop that is still progressing past base time', () => {
    let s = createAdaptiveBudget(CONFIG, 0)
    s = recordProgress(s, { timestamp: 0, errorCount: 8, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 1500, errorCount: 5, filesApplied: 1 }) // past base 1000
    // currently progressing (errors dropped) → must not stop even though elapsed > base
    const decision = evaluateBudget(s, 1600)
    expect(decision.madeProgress).toBe(true)
    expect(decision.shouldStop).toBe(false)
  })

  it('stops at the hard time cap regardless of progress', () => {
    let s = createAdaptiveBudget(CONFIG, 0)
    s = recordProgress(s, { timestamp: 0, errorCount: 8, filesApplied: 0 })
    s = recordProgress(s, { timestamp: 100, errorCount: 4, filesApplied: 1 })
    const decision = evaluateBudget(s, CONFIG.hardMaxWallClockMs + 1)
    expect(decision.shouldStop).toBe(true)
    expect(decision.stopReason).toBe('hard_cap_time')
  })
})
