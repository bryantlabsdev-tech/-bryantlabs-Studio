import type { PerformanceTier } from '@/lib/performance/tier'

/** Limits only — does not change planning, context, or reasoning prompts. */
export interface AgentExecutionBudget {
  tier: PerformanceTier
  label: string
  runLabel: string
  maxToolSteps: number
  maxRunAttempts: number
  maxErrorRepairAttempts: number
  maxVerifyCommands: number
  /** Dev-server diagnostics only (no tsc + npm run build pass) */
  lightVerification: boolean
  runWallClockMs: number
  /** Per-command shell timeout (npm install/build may use longer caps). */
  commandTimeoutMs: number
}

const BUDGETS: Record<PerformanceTier, AgentExecutionBudget> = {
  fast: {
    tier: 'fast',
    label: 'Fast',
    runLabel: 'Fast run',
    maxToolSteps: 16,
    maxRunAttempts: 2,
    maxErrorRepairAttempts: 1,
    maxVerifyCommands: 1,
    lightVerification: true,
    runWallClockMs: 5 * 60 * 1000,
    commandTimeoutMs: 2 * 60 * 1000,
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced',
    runLabel: 'Standard run',
    maxToolSteps: 28,
    maxRunAttempts: 3,
    maxErrorRepairAttempts: 3,
    maxVerifyCommands: 2,
    lightVerification: false,
    runWallClockMs: 10 * 60 * 1000,
    commandTimeoutMs: 2.5 * 60 * 1000,
  },
  deep: {
    tier: 'deep',
    label: 'Deep',
    runLabel: 'Extended run',
    maxToolSteps: 36,
    maxRunAttempts: 5,
    maxErrorRepairAttempts: 5,
    maxVerifyCommands: 3,
    lightVerification: false,
    runWallClockMs: 15 * 60 * 1000,
    commandTimeoutMs: 3 * 60 * 1000,
  },
}

export function getAgentExecutionBudget(tier: PerformanceTier = 'balanced'): AgentExecutionBudget {
  return BUDGETS[tier] ?? BUDGETS.balanced
}
