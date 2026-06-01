import { describe, expect, it } from 'vitest'
import { createFreshDomainRunContext } from '@/lib/agent/app-intent'
import {
  buildPostScaffoldAgentPlan,
  POST_SCAFFOLD_PLAN_REBUILT_LOG,
  shouldUsePostScaffoldDeterministicPlan,
} from '@/lib/agent/post-scaffold-pipeline'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

const COUNTER_PROMPT = `Build a simple counter app from scratch.
Use React + TypeScript + Vite.
Requirements: Counter display, Increase, Decrease, Reset, dark theme, mobile friendly.`

function viteMap(): ProjectFileMap {
  const paths = new Set([
    'package.json',
    'vite.config.ts',
    'src/main.tsx',
    'src/App.tsx',
    'src/index.css',
  ])
  return {
    projectId: 'p1',
    existingPaths: paths,
    indexedPaths: paths,
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

describe('post-scaffold pipeline', () => {
  it('uses deterministic plan after scaffold for counter greenfield', () => {
    const ctx = createFreshDomainRunContext(COUNTER_PROMPT)
    expect(ctx.scaffoldMode).toBe(true)
    expect(
      shouldUsePostScaffoldDeterministicPlan({
        objective: COUNTER_PROMPT,
        scaffoldJustCompleted: true,
        domainCtx: ctx,
      })
    ).toBe(true)
    expect(
      shouldUsePostScaffoldDeterministicPlan({
        objective: COUNTER_PROMPT,
        scaffoldJustCompleted: false,
        domainCtx: ctx,
      })
    ).toBe(false)
  })

  it('counter post-scaffold plan targets App.tsx and index.css', () => {
    const ctx = createFreshDomainRunContext(COUNTER_PROMPT)
    const plan = buildPostScaffoldAgentPlan(COUNTER_PROMPT, ctx, viteMap())
    expect(plan.fileClassification?.editExistingFiles).toContain('src/App.tsx')
    expect(plan.fileClassification?.editExistingFiles).toContain('src/index.css')
    expect(plan.filesLikelyChanged.length).toBeGreaterThan(0)
    expect(plan.summary.toLowerCase()).toContain('counter')
  })

  it('gas tracker post-scaffold plan includes blueprint creates', () => {
    const prompt =
      'Build a production-ready mobile-first Gas Tracker app from scratch'
    const ctx = createFreshDomainRunContext(prompt)
    const plan = buildPostScaffoldAgentPlan(prompt, ctx, viteMap())
    expect(plan.fileClassification?.createNewFiles).toContain(
      'src/components/FuelEntryForm.tsx'
    )
  })

  it('exports expected log tokens', () => {
    expect(POST_SCAFFOLD_PLAN_REBUILT_LOG).toBe('postScaffoldPlanRebuilt=true')
  })
})
