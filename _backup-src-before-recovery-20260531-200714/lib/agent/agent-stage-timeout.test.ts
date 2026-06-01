import { describe, expect, it } from 'vitest'
import {
  PLANNING_CHAT_TIMEOUT_MS_BY_TIER,
  resolvePlanningChatTimeoutMs,
} from '@/lib/agent/agent-stage-timeout'

describe('resolvePlanningChatTimeoutMs', () => {
  it('maps Fast/Balanced/Deep to 15s/30s/60s', () => {
    expect(resolvePlanningChatTimeoutMs('fast')).toBe(15_000)
    expect(resolvePlanningChatTimeoutMs('balanced')).toBe(30_000)
    expect(resolvePlanningChatTimeoutMs('deep')).toBe(60_000)
    expect(PLANNING_CHAT_TIMEOUT_MS_BY_TIER.fast).toBe(15_000)
  })
})
