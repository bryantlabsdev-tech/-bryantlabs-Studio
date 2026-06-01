import { describe, expect, it } from 'vitest'
import { shouldIncrementUnreadCount } from '@/components/agent/composer/ComposerRunStream'

describe('shouldIncrementUnreadCount', () => {
  it('increments only when real output arrives while auto-follow is off', () => {
    expect(
      shouldIncrementUnreadCount({
        autoFollowEnabled: false,
        hasSeenOutput: true,
        hasToolStepOutput: true,
      })
    ).toBe(true)
  })

  it('does not increment for first render or heartbeat-only idle state', () => {
    expect(
      shouldIncrementUnreadCount({
        autoFollowEnabled: false,
        hasSeenOutput: false,
        hasToolStepOutput: true,
      })
    ).toBe(false)

    expect(
      shouldIncrementUnreadCount({
        autoFollowEnabled: false,
        hasSeenOutput: true,
        hasToolStepOutput: false,
      })
    ).toBe(false)
  })
})
