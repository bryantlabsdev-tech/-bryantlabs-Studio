import { describe, expect, it } from 'vitest'
import { buildGenericProductPlanPromptBlock } from '@/lib/agent/generic-product-planning'
import { createFreshDomainRunContext, resolveAppTaskRouting } from '@/lib/agent/app-intent'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { shouldUseBroadUiDirectGenerationFirst } from '@/lib/agent/broad-ui-direct-generation'
import {
  createGreenfieldRunLock,
  extractUserFollowUp,
  routingIntentObjective,
  userIntentObjectiveForRouting,
} from '@/lib/agent/greenfield-run-state'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

const EXPENSE_GREENFIELD =
  'Build a production-ready mobile-first Expense Tracker app from scratch.'

/** Mirrors how a follow-up run objective is assembled: original prompt + follow-up. */
function followUpObjective(base: string, followUp: string): string {
  return `${base}\n\nUser follow-up:\n${followUp}`
}

const GAS =
  'Build a production-ready mobile-first Gas Tracker app from scratch.'

function bloatedObjective(base: string): string {
  const planning = buildGenericProductPlanPromptBlock(base, 'gas_tracker', {
    existingPaths: new Set(['src/App.tsx', 'src/components/FuelEntryForm.tsx']),
  })
  const ctx = [
    '## AGENT RUN CONTEXT',
    '- Edit only files required for this run; preserve existing architecture.',
    '- Indexed 10 files on disk after scaffold.',
  ].join('\n')
  return `${base}\n\n${planning}\n\n${ctx}`
}

describe('greenfield run lock', () => {
  it('detects gas tracker from scratch as greenfield', () => {
    expect(createGreenfieldRunLock(GAS).runStartedAsGreenfield).toBe(true)
  })

  it('does not treat bloated objective with injected planning as enhancement', () => {
    const bloated = bloatedObjective(GAS)
    expect(bloated).toContain('GENERIC APP BUILDER MODE')
    expect(isEnhancementIntent(bloated)).toBe(false)
    expect(userIntentObjectiveForRouting(bloated)).toBe(GAS)
  })

  it('keeps broad UI routing when runStartedAsGreenfield is set', () => {
    const bloated = bloatedObjective(GAS)
    const routing = resolveAppTaskRouting(bloated, { runStartedAsGreenfield: true })
    expect(routing.enhancementIntent).toBe(false)
    expect(routing.broadUiDirectGeneration).toBe(true)
    expect(routing.repairMode).toBe('none')
  })

  it('domain context includes runStartedAsGreenfield for gas prompt', () => {
    const ctx = createFreshDomainRunContext(GAS)
    expect(ctx.runStartedAsGreenfield).toBe(true)
    expect(ctx.enhancementIntent).toBe(false)
    expect(ctx.broadUiDirectGeneration).toBe(true)
  })

  it('edit policy stays broad rebuild for greenfield lock', () => {
    const bloated = bloatedObjective(GAS)
    const policy = resolveEditPolicy({
      objective: bloated,
      runStartedAsGreenfield: true,
    })
    expect(policy.kind).toBe('broad_rebuild')
    expect(policy.label).toBe('Broad UI rebuild')
    expect(
      shouldUseBroadUiDirectGenerationFirst({
        editPolicy: policy,
        objective: bloated,
        runStartedAsGreenfield: true,
      })
    ).toBe(true)
  })
})

describe('follow-up / fix runs are not greenfield', () => {
  const followUp = followUpObjective(
    EXPENSE_GREENFIELD,
    'Fix the expense add behavior — new expenses are not appearing in the list.'
  )

  it('extracts the follow-up text as the current ask', () => {
    expect(extractUserFollowUp(followUp)).toBe(
      'Fix the expense add behavior — new expenses are not appearing in the list.'
    )
    expect(extractUserFollowUp(EXPENSE_GREENFIELD)).toBeNull()
  })

  it('routes by the follow-up text, not the original build prompt', () => {
    expect(routingIntentObjective(followUp)).toBe(
      'Fix the expense add behavior — new expenses are not appearing in the list.'
    )
    expect(routingIntentObjective(EXPENSE_GREENFIELD)).toBe(EXPENSE_GREENFIELD)
  })

  it('does not classify a fix follow-up as a greenfield create', () => {
    // The original prompt alone is greenfield…
    expect(isGreenfieldCreatePrompt(EXPENSE_GREENFIELD)).toBe(true)
    // …but the fix follow-up that continues the run is not.
    expect(isGreenfieldCreatePrompt(followUp)).toBe(false)
    expect(createGreenfieldRunLock(followUp).runStartedAsGreenfield).toBe(false)
  })

  it('uses surgical edit policy for a fix follow-up (no App.tsx rewrite)', () => {
    const ctx = createFreshDomainRunContext(followUp)
    expect(ctx.runStartedAsGreenfield).toBe(false)
    expect(ctx.broadUiRebuild).toBe(false)
    expect(ctx.broadUiDirectGeneration).toBe(false)
    expect(ctx.scaffoldMode).toBe(false)

    const policy = resolveEditPolicy({
      objective: followUp,
      runStartedAsGreenfield: ctx.runStartedAsGreenfield,
    })
    expect(policy.kind).toBe('surgical')
    expect(policy.allowFullRewriteOnPath('src/App.tsx')).toBe(false)
  })

  it('still honors a follow-up that explicitly asks to rebuild from scratch', () => {
    const pivot = followUpObjective(
      EXPENSE_GREENFIELD,
      'Scrap this and build a brand new Todo app from scratch.'
    )
    expect(isGreenfieldCreatePrompt(pivot)).toBe(true)
    expect(createGreenfieldRunLock(pivot).runStartedAsGreenfield).toBe(true)
  })
})
