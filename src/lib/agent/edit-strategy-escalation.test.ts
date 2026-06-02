import { describe, expect, it } from 'vitest'
import {
  advanceRunEditStrategy,
  MIN_SURGICAL_ATTEMPTS_BEFORE_FULL_REGEN,
} from '@/lib/agent/edit-strategy-escalation'

describe('advanceRunEditStrategy — surgical retries before full regeneration (P4)', () => {
  const objective = 'Fix the add behavior'

  it('stays on surgical until the minimum surgical attempts are exhausted', () => {
    for (let attempt = 0; attempt < MIN_SURGICAL_ATTEMPTS_BEFORE_FULL_REGEN; attempt++) {
      const res = advanceRunEditStrategy('surgical', objective, {
        surgicalAttempts: attempt,
      })
      expect(res.next).toBe('surgical')
      expect(res.objectiveSuffix).toMatch(/find\+replace/i)
    }
  })

  it('escalates to full regeneration only after surgical repair fails repeatedly', () => {
    const res = advanceRunEditStrategy('surgical', objective, {
      surgicalAttempts: MIN_SURGICAL_ATTEMPTS_BEFORE_FULL_REGEN,
    })
    expect(res.next).toBe('full_regeneration')
  })

  it('without an attempt count, preserves legacy single-step escalation', () => {
    const res = advanceRunEditStrategy('surgical', objective)
    expect(res.next).toBe('full_regeneration')
  })

  it('continues escalating full_regeneration -> deterministic_template -> escalate', () => {
    expect(advanceRunEditStrategy('full_regeneration', objective).next).toBe(
      'deterministic_template'
    )
    expect(advanceRunEditStrategy('deterministic_template', objective).next).toBe('escalate')
  })
})
