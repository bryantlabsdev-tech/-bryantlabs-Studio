import { describe, expect, it } from 'vitest'
import {
  complexityScoreFromEstimate,
  estimateAppComplexity,
  extractPromptFeatures,
  maxPlannedFilesForComplexity,
  recommendedFileCountForPlan,
  validatePlannerFileCount,
} from '@/lib/agent/dynamic-heuristic-planner'
import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import { rewriteGreenfieldPathsForChildProject } from '@/lib/agent/greenfield-child-project'

const EXPENSE_MVP =
  'Build a simple Expense Tracker MVP with add expense, delete expense, total spent, localStorage, and dark mode.'

const EXPENSE_PRODUCTION =
  'Build a production-ready mobile-first Expense Tracker app from scratch with forms to add entries, list history, totals, and local storage.'

const COUNTER = 'Build a simple counter app from scratch with one button.'
const CRM =
  'Build a production-ready CRM app from scratch with contacts list, forms, dashboard stats, search, filter, auth, and multiple pages.'
const PM =
  'Build a production-ready project management platform from scratch with tasks, teams, dashboard analytics, charts, settings, API backend, validation, and multiple screens.'

describe('dynamic heuristic planner', () => {
  it('classifies simple expense MVP as small with <=5 files', () => {
    const extraction = extractPromptFeatures(EXPENSE_MVP)
    const estimated = estimateAppComplexity(EXPENSE_MVP, extraction)
    const score = complexityScoreFromEstimate(estimated, extraction, EXPENSE_MVP)
    expect(score).toBe('small')

    const recommended = recommendedFileCountForPlan({
      score,
      featureCount: 5,
      screenCount: 1,
      productionReady: extraction.productionReady,
      preferMinimal: true,
      needsStorageLib: true,
    })
    expect(recommended).toBeLessThanOrEqual(5)

    const bp = inferDynamicAppBlueprint(EXPENSE_MVP)
    expect(bp.complexityScore).toBe('small')
    expect(bp.recommendedFileCount).toBeLessThanOrEqual(5)
    expect(bp.allPaths.length).toBeLessThanOrEqual(5)
    expect(bp.plannerValidationPassed).toBe(true)
    expect(bp.allPaths).toContain('src/App.tsx')
    expect(bp.allPaths).toContain('src/index.css')
    expect(bp.allPaths.some((p) => /EntryForm|ItemList|pages\//i.test(p))).toBe(false)

    const testPaths = rewriteGreenfieldPathsForChildProject(
      bp.allPaths,
      '/Users/me/Desktop/APPS/BLAI',
      EXPENSE_MVP
    )
    expect(testPaths).toContain('projects/expense-tracker/src/App.tsx')
    expect(testPaths.every((p) => p.startsWith('projects/expense-tracker/'))).toBe(
      true
    )
  })

  it('classifies counter as tiny/simple with few files', () => {
    const bp = inferDynamicAppBlueprint(COUNTER)
    expect(bp.allPaths).toContain('src/App.tsx')
    expect(bp.allPaths).toContain('src/index.css')
    expect(bp.allPaths.length).toBeLessThanOrEqual(5)
    expect(['tiny', 'small']).toContain(bp.complexityScore)
    expect(bp.plannerValidationPassed).toBe(true)
  })

  it('plans production expense tracker with more files than MVP', () => {
    const existing = new Set(['src/App.tsx', 'src/index.css', 'src/main.tsx'])
    const mvp = inferDynamicAppBlueprint(EXPENSE_MVP, { existingPaths: existing })
    const prod = inferDynamicAppBlueprint(EXPENSE_PRODUCTION, { existingPaths: existing })
    expect(prod.allPaths.length).toBeGreaterThanOrEqual(mvp.allPaths.length)
    expect(prod.recommendedFileCount).toBeGreaterThanOrEqual(mvp.recommendedFileCount)
  })

  it('plans CRM with many feature-driven files', () => {
    const bp = inferDynamicAppBlueprint(CRM)
    expect(bp.allPaths.length).toBeGreaterThanOrEqual(6)
    expect(bp.allPaths.length).toBeLessThanOrEqual(25)
    expect(['medium', 'large', 'small']).toContain(bp.complexityScore)
    expect(bp.plannerValidationPassed).toBe(true)
  })

  it('plans project management toward upper file range', () => {
    const bp = inferDynamicAppBlueprint(PM)
    expect(bp.complexityScore).toBe('large')
    expect(bp.recommendedFileCount).toBeGreaterThanOrEqual(12)
    expect(bp.allPaths.some((p) => /pages\//.test(p))).toBe(true)
    expect(bp.plannerValidationPassed).toBe(true)
  })

  it('scales max files with feature count', () => {
    const sparse = extractPromptFeatures('Build a hello app')
    const rich = extractPromptFeatures(CRM)
    expect(rich.count).toBeGreaterThan(sparse.count)
    const sparseMax = maxPlannedFilesForComplexity(
      estimateAppComplexity('Build a hello app', sparse),
      sparse.count,
      false
    )
    const richMax = maxPlannedFilesForComplexity(
      estimateAppComplexity(CRM, rich),
      rich.count,
      true
    )
    expect(richMax).toBeGreaterThan(sparseMax)
  })

  it('validatePlannerFileCount allows 25% over recommended', () => {
    expect(validatePlannerFileCount(5, 4).ok).toBe(true)
    expect(validatePlannerFileCount(7, 4).ok).toBe(false)
  })
})
