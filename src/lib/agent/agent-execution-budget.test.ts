import { describe, it, expect } from 'vitest'
import { getAgentExecutionBudget } from '@/lib/agent/agent-execution-budget'

describe('agent-execution-budget', () => {
  it('fast has lighter limits than deep', () => {
    const fast = getAgentExecutionBudget('fast')
    const balanced = getAgentExecutionBudget('balanced')
    const deep = getAgentExecutionBudget('deep')
    expect(fast.maxToolSteps).toBeLessThan(deep.maxToolSteps)
    expect(fast.lightVerification).toBe(true)
    expect(deep.lightVerification).toBe(false)
    expect(fast.maxErrorRepairAttempts).toBeLessThan(deep.maxErrorRepairAttempts)
    expect(fast.runWallClockMs).toBe(5 * 60 * 1000)
    expect(balanced.runWallClockMs).toBe(10 * 60 * 1000)
    expect(deep.runWallClockMs).toBe(15 * 60 * 1000)
    expect(deep.runWallClockMs).toBeGreaterThan(fast.runWallClockMs)
    expect(deep.commandTimeoutMs).toBeGreaterThanOrEqual(fast.commandTimeoutMs)
    expect(balanced.maxErrorRepairAttempts).toBe(3)
    expect(deep.maxErrorRepairAttempts).toBeGreaterThanOrEqual(5)
  })
})
