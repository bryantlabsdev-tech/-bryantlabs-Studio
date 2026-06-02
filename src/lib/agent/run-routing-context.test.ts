import { describe, expect, it } from 'vitest'
import {
  isEffectiveGreenfieldCreate,
  refreshDomainRunContext,
  shouldEnforceFullOutcomeChecklist,
} from '@/lib/agent/run-routing-context'

const EXPENSE =
  'Build a production-ready mobile-first Expense Tracker app from scratch.'

describe('run-routing-context', () => {
  it('treats fix follow-up as non-greenfield', () => {
    const followUp = `${EXPENSE}\n\nUser follow-up:\nFix the add expense bug.`
    expect(isEffectiveGreenfieldCreate(followUp)).toBe(false)
    const ctx = refreshDomainRunContext(followUp)
    expect(ctx.runStartedAsGreenfield).toBe(false)
    expect(ctx.broadUiRebuild).toBe(false)
  })

  it('still treats explicit create follow-up as greenfield', () => {
    const pivot = `${EXPENSE}\n\nUser follow-up:\nBuild a brand new Todo app from scratch.`
    expect(isEffectiveGreenfieldCreate(pivot)).toBe(true)
  })

  it('skips full outcome checklist for fix follow-up on greenfield-started app', () => {
    const started = refreshDomainRunContext(EXPENSE)
    const followUp = `${EXPENSE}\n\nUser follow-up:\nFix validation on submit.`
    const after = refreshDomainRunContext(followUp, started)
    expect(
      shouldEnforceFullOutcomeChecklist({ objective: followUp, domainCtx: after })
    ).toBe(false)
  })
})
