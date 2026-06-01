import { describe, expect, it } from 'vitest'
import {
  formatDynamicHeuristicPlannerLogFromBlueprint,
  inferDynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'

const CRM =
  'Build a production-ready CRM app from scratch with contacts list, forms, dashboard stats, search, filter, auth, and multiple pages.'
const GAS = 'Build a production-ready mobile-first Gas Tracker app from scratch'

describe('inferDynamicAppBlueprint', () => {
  it('plans generic structural files from prompt without product catalog', () => {
    const bp = inferDynamicAppBlueprint(CRM)
    expect(bp.allPaths.length).toBeGreaterThan(4)
    expect(bp.allPaths).toContain('src/App.tsx')
    expect(bp.allPaths).toContain('src/index.css')
    expect(bp.allPaths.some((p) => p.includes('components/'))).toBe(true)
    expect(bp.allPaths.some((p) => /FuelEntryForm|HabitForm|CounterControls/i.test(p))).toBe(
      false
    )
  })

  it('uses prompt keywords for verification, not hardcoded product modules', () => {
    const bp = inferDynamicAppBlueprint(GAS)
    const keywordCheck = bp.verificationChecks.find((c) => c.id === 'prompt_keywords')
    expect(keywordCheck).toBeDefined()
    expect(keywordCheck!.keywords.length).toBeGreaterThan(0)
  })

  it('infers entry form for medium+ prompts only', () => {
    const bp = inferDynamicAppBlueprint(
      'Build a production-ready CRM with multiple pages, forms to add contacts, and dashboard from scratch'
    )
    expect(bp.allPaths.some((p) => /EntryForm|components\//i.test(p))).toBe(true)
  })

  it('emits dynamic heuristic planner log fields', () => {
    const bp = inferDynamicAppBlueprint(CRM)
    const line = formatDynamicHeuristicPlannerLogFromBlueprint(bp)
    expect(line).toContain('dynamicHeuristicPlanner=true')
    expect(line).toContain('promptFeatureCount=')
    expect(line).toContain('estimatedComplexity=')
    expect(line).toContain('plannedFilesCount=')
    expect(line).toContain('plannedFiles=')
    expect(line).toContain('checksCount=')
  })

  it('always includes shell paths when scaffold files already exist', () => {
    const existing = new Set(['src/App.tsx', 'src/index.css', 'package.json'])
    const bp = inferDynamicAppBlueprint(
      'Build a production-ready tracker with form, list, and storage from scratch',
      { existingPaths: existing }
    )
    expect(bp.allPaths).toContain('src/App.tsx')
    expect(bp.allPaths).toContain('src/index.css')
    expect(bp.allPaths.length).toBeGreaterThanOrEqual(5)
  })
})
