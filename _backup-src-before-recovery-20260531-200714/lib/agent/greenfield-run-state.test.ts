import { describe, expect, it } from 'vitest'
import { buildGenericProductPlanPromptBlock } from '@/lib/agent/generic-product-planning'
import { createFreshDomainRunContext, resolveAppTaskRouting } from '@/lib/agent/app-intent'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { shouldUseBroadUiDirectGenerationFirst } from '@/lib/agent/broad-ui-direct-generation'
import {
  createGreenfieldRunLock,
  userIntentObjectiveForRouting,
} from '@/lib/agent/greenfield-run-state'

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
