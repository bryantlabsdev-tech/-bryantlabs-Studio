import { describe, expect, it } from 'vitest'
import {
  createFreshDomainRunContext,
  detectAppIntent,
  formatDomainRoutingLogLine,
  isCalculatorAppIntent,
  isCounterAppIntent,
  isFromScratchAppTask,
  resolveAppTaskRouting,
  shouldUseGenericScaffoldMode,
} from '@/lib/agent/app-intent'
import { inferProductIntent } from '@/lib/agent/product-intent'
import { extractTaskRequirements } from '@/lib/agent/task-verification/requirements'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'

const CALC_PROMPT = 'Build a calculator app with keypad and equals'
const COUNTER_PROMPT = 'Create a simple counter app from scratch'
const CRM_PROMPT = 'Build a production-ready mobile-first CRM app from scratch'

describe('app intent routing (generic-only)', () => {
  it('all prompts resolve to generic_react_app', () => {
    expect(detectAppIntent(CALC_PROMPT)).toBe('generic_react_app')
    expect(detectAppIntent(COUNTER_PROMPT)).toBe('generic_react_app')
    expect(detectAppIntent(CRM_PROMPT)).toBe('generic_react_app')
  })

  it('uses generic domain pack and checklist for every app', () => {
    const ctx = createFreshDomainRunContext(CRM_PROMPT)
    expect(ctx.domainPackId).toBe('generic')
    expect(ctx.outcomeChecklistId).toBe('generic_app')
    expect(ctx.requiredClassNames).toEqual([])
    expect(ctx.profileId).toBe('generic_react_ui')
  })

  it('product intent is slugified from prompt, not a fixed catalog id', () => {
    expect(inferProductIntent(CRM_PROMPT)).toBe('crm')
    expect(inferProductIntent('Build a gas tracker app from scratch')).toBe('gas_tracker')
  })

  it('greenfield from scratch enables scaffold and broad UI direct', () => {
    expect(isFromScratchAppTask(COUNTER_PROMPT)).toBe(true)
    const routing = resolveAppTaskRouting(COUNTER_PROMPT)
    expect(routing.broadUiDirectGeneration).toBe(true)
    expect(routing.enhancementIntent).toBe(false)
  })

  it('no calculator/counter-specific intent helpers', () => {
    expect(isCalculatorAppIntent(CALC_PROMPT)).toBe(false)
    expect(isCounterAppIntent(COUNTER_PROMPT)).toBe(false)
  })

  it('requirements come from generic pack + dynamic blueprint', () => {
    const reqs = extractTaskRequirements(CRM_PROMPT)
    expect(reqs.some((r) => r.id === 'generic_app_entry')).toBe(true)
    expect(reqs.some((r) => r.id === 'counter_increment')).toBe(false)
  })

  it('domain routing log reflects generic architecture', () => {
    const line = formatDomainRoutingLogLine(createFreshDomainRunContext(CRM_PROMPT))
    expect(line).toContain('appIntent=generic_react_app')
    expect(line).toContain('domainPack=generic')
    expect(line).not.toContain('calculator_upgrade')
  })

  it('dashboard without greenfield signals does not force scaffold', () => {
    expect(shouldUseGenericScaffoldMode('Build a dashboard with charts')).toBe(false)
  })

  it('counter from scratch still uses broad rebuild routing', () => {
    expect(isBroadUiRebuildIntent(COUNTER_PROMPT)).toBe(true)
  })
})
