import { describe, expect, it } from 'vitest'
import {
  detectVerifierProfile,
  extractTaskRequirements,
} from '@/lib/agent/task-verification/requirements'

describe('task requirement extraction', () => {
  it('keeps generic profile for weak generic wording', () => {
    const profile = detectVerifierProfile(
      'Update dashboard buttons and reset filters when user clicks save'
    )
    expect(profile).toBe('generic_react_ui')
  })

  it('selects calculator profile when objective includes calculator', () => {
    const profile = detectVerifierProfile('Build a calculator app with keypad')
    expect(profile).toBe('calculator_upgrade')
    const profile2 = detectVerifierProfile(
      'Build a calculator app with keypad, equals, and expression evaluator'
    )
    expect(profile2).toBe('calculator_upgrade')
    const reqs = extractTaskRequirements(
      'Build a calculator app with keypad, equals, and expression evaluator',
      profile2
    )
    expect(reqs.length).toBeGreaterThan(0)
  })

  it('returns generic requirements for non-pack tasks', () => {
    const reqs = extractTaskRequirements('Build a CRM dashboard with cards and filters', 'generic_react_ui')
    expect(reqs.some((r) => r.id === 'preview_no_placeholder_ui')).toBe(true)
  })
})
