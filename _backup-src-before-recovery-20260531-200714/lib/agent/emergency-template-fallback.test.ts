import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  EMERGENCY_FALLBACK_USED_MESSAGE,
  isEmergencyTemplateFallbackEnabled,
} from '@/lib/agent/emergency-template-fallback'
import { resolveDeterministicToolPlan } from '@/lib/agent/tool-loop/deterministic-tool-plan'

describe('emergency template fallback', () => {
  it('is disabled by default', () => {
    expect(isEmergencyTemplateFallbackEnabled(DEFAULT_SETTINGS)).toBe(false)
    expect(isEmergencyTemplateFallbackEnabled(undefined)).toBe(false)
  })

  it('never returns deterministic tool plans (templates removed)', () => {
    const objective = 'Build a calculator with a real keypad'
    expect(resolveDeterministicToolPlan(objective)).toBeNull()
    expect(
      resolveDeterministicToolPlan(objective, {
        ...DEFAULT_SETTINGS,
        useEmergencyTemplateFallback: true,
      })
    ).toBeNull()
  })

  it('exports a stable user-visible message', () => {
    expect(EMERGENCY_FALLBACK_USED_MESSAGE).toBe('Emergency fallback template used')
  })
})
