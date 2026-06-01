import { describe, expect, it } from 'vitest'
import {
  effectiveMaxRunAttempts,
  effectiveOutcomeAttemptCap,
  requiresFullGreenfieldVerification,
} from '@/lib/agent/greenfield-run-policy'

describe('greenfield-run-policy', () => {
  it('forces full verification for greenfield on fast tier', () => {
    expect(
      requiresFullGreenfieldVerification({
        runStartedAsGreenfield: true,
        lightVerification: true,
      })
    ).toBe(true)
    expect(
      requiresFullGreenfieldVerification({
        runStartedAsGreenfield: false,
        lightVerification: true,
      })
    ).toBe(false)
  })

  it('bumps max attempts for greenfield to at least 6', () => {
    expect(
      effectiveMaxRunAttempts({ baseMax: 2, runStartedAsGreenfield: true })
    ).toBe(6)
    expect(
      effectiveMaxRunAttempts({ baseMax: 5, runStartedAsGreenfield: false })
    ).toBe(5)
  })

  it('caps outcome retries for greenfield at at least 6', () => {
    expect(
      effectiveOutcomeAttemptCap({ maxAttempts: 4, runStartedAsGreenfield: true })
    ).toBe(6)
    expect(
      effectiveOutcomeAttemptCap({ maxAttempts: 8, runStartedAsGreenfield: false })
    ).toBe(8)
  })
})
