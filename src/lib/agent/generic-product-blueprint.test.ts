import { describe, expect, it } from 'vitest'
import {
  buildGenericProductBlueprint,
  mergeBlueprintIntoPlan,
  sortBroadUiGenerationOrder,
} from '@/lib/agent/generic-product-blueprint'
import { inferPlanningMode } from '@/lib/agent/planning-mode'
import { inferGenericScaffoldTemplate } from '@/lib/agent/generic-scaffold-template'
import type { AgentPlan } from '@/types/agent'

const GAS = 'Build a production-ready mobile-first Gas Tracker app.'

describe('generic product blueprint', () => {
  it('gas tracker blueprint lists modules in generation order', () => {
    const bp = buildGenericProductBlueprint(GAS)
    expect(bp.dynamic.displayName.toLowerCase()).toContain('gas')
    expect(bp.createPaths.some((p) => /FuelEntryForm/i.test(p))).toBe(true)
    expect(bp.broadUiDirectPaths.at(-1)).toMatch(/index\.css$/i)
    const sorted = sortBroadUiGenerationOrder([
      'src/index.css',
      'src/App.tsx',
      'src/types.ts',
      'src/components/Dashboard.tsx',
    ])
    expect(sorted[0]).toBe('src/types.ts')
    expect(sorted.at(-1)).toBe('src/index.css')
  })

  it('scaffold prompts force create_new planning mode', () => {
    expect(inferPlanningMode(GAS, undefined, { scaffoldMode: true })).toBe('create_new')
    expect(inferPlanningMode(GAS)).toBe('create_new')
  })

  it('mergeBlueprintIntoPlan adds missing create paths', () => {
    const plan: AgentPlan = {
      summary: 'test',
      steps: [],
      filesLikelyChanged: [{ path: 'src/App.tsx', reason: 'entry', risk: 'low', newFile: false }],
      risks: [],
      approvalQuestion: 'ok?',
    }
    const bp = buildGenericProductBlueprint(GAS)
    const merged = mergeBlueprintIntoPlan(plan, bp)
    expect(
      merged.fileClassification?.createNewFiles?.some((p) => /FuelEntryForm/i.test(p))
    ).toBe(true)
    expect(merged.fileClassification?.editExistingFiles).toContain('src/App.tsx')
  })

  it('infers nextjs template from prompt', () => {
    expect(
      inferGenericScaffoldTemplate('Build a Next.js dashboard app from scratch')
    ).toBe('nextjs')
  })
})
