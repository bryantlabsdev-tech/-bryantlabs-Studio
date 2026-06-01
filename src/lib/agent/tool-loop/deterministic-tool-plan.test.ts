import { describe, expect, it } from 'vitest'
import { resolveDeterministicTemplateId } from '@/lib/agent/tool-loop/deterministic-tool-plan'

describe('deterministic template routing', () => {
  it('routes explicit calculator app requests to calculator template', () => {
    expect(resolveDeterministicTemplateId('Build a calculator with a real keypad')).toBe(
      'calculator'
    )
  })

  it('does not route generic increment wording to counter template', () => {
    expect(
      resolveDeterministicTemplateId(
        'Rebuild the settings page and increment telemetry counters in analytics output'
      )
    ).toBeNull()
  })

  it('routes explicit counter app requests to counter template', () => {
    expect(
      resolveDeterministicTemplateId('Turn this into a counter app with increment and reset')
    ).toBe('counter')
  })
})
