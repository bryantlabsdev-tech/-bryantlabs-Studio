import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { planGreenfieldAppWithLlm } from '@/lib/agent/greenfield-llm-planner'
import {
  LOG_PLANNING_TIMEOUT,
  PLANNING_CHAT_TIMEOUT_MS_BY_TIER,
  resolvePlanningChatTimeoutMs,
} from '@/lib/agent/agent-stage-timeout'
import { LOG_DETERMINISTIC_GREENFIELD_FALLBACK } from '@/lib/agent/deterministic-greenfield-agent-plan'

describe('planGreenfieldAppWithLlm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses tier-based single planner timeout (balanced 30s)', () => {
    expect(resolvePlanningChatTimeoutMs('balanced')).toBe(
      PLANNING_CHAT_TIMEOUT_MS_BY_TIER.balanced
    )
    expect(PLANNING_CHAT_TIMEOUT_MS_BY_TIER.fast).toBe(15_000)
    expect(PLANNING_CHAT_TIMEOUT_MS_BY_TIER.deep).toBe(60_000)
  })

  it('falls back to heuristic on planner timeout without calling chat twice', async () => {
    vi.useFakeTimers()
    vi.mocked(completeChatForAgent).mockImplementation(
      () => new Promise(() => {})
    )

    const logs: string[] = []
    const pending = planGreenfieldAppWithLlm('Build a counter app from scratch', DEFAULT_SETTINGS, {
      onLog: (l) => logs.push(l),
    })

    await vi.advanceTimersByTimeAsync(PLANNING_CHAT_TIMEOUT_MS_BY_TIER.balanced + 100)
    const result = await pending
    vi.useRealTimers()

    expect(completeChatForAgent).toHaveBeenCalledTimes(1)
    expect(completeChatForAgent).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ skipPlanningStageTimeout: true })
    )
    expect(result.llmPlannerUsed).toBe(false)
    expect(result.plan.files.length).toBeGreaterThan(0)
    expect(logs).toContain(LOG_PLANNING_TIMEOUT)
    expect(logs.some((l) => l.includes(LOG_DETERMINISTIC_GREENFIELD_FALLBACK))).toBe(
      true
    )
  })

  it('does not collapse multi-file heuristic when LLM returns only App and CSS', async () => {
    const objective =
      'Build a production-ready Expense Tracker app with dashboard, CSV export, and localStorage.'
    vi.mocked(completeChatForAgent).mockResolvedValue(
      JSON.stringify({
        displayName: 'Expense Tracker',
        purpose: 'Track expenses',
        files: [
          { path: 'src/App.tsx', role: 'app', label: 'App' },
          { path: 'src/index.css', role: 'styles', label: 'Styles' },
        ],
        verificationChecks: [],
      })
    )

    const { plan, llmPlannerUsed } = await planGreenfieldAppWithLlm(
      objective,
      DEFAULT_SETTINGS
    )

    expect(llmPlannerUsed).toBe(true)
    expect(plan.files.length).toBeGreaterThan(3)
    expect(plan.files).not.toEqual(['src/App.tsx', 'src/index.css'])
  })

  afterEach(() => {
    vi.useRealTimers()
  })
})
