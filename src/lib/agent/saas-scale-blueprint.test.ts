import { describe, expect, it } from 'vitest'
import {
  detectEntities,
  detectSaaSScale,
  inferSaaSScaleBlueprint,
  planSaaSScaleGeneration,
} from '@/lib/agent/saas-scale-blueprint'

describe('detectSaaSScale', () => {
  it('detects CRM / dashboard / admin / saas prompts', () => {
    expect(detectSaaSScale('Build a CRM for sales teams')).toBe(true)
    expect(detectSaaSScale('Build an admin dashboard')).toBe(true)
    expect(detectSaaSScale('Create a multi-route SaaS platform')).toBe(true)
  })

  it('detects scale from multiple entities', () => {
    expect(detectSaaSScale('App to manage contacts, deals and invoices')).toBe(true)
  })

  it('does not flag a small single-purpose app', () => {
    expect(detectSaaSScale('Build a calculator')).toBe(false)
    expect(detectSaaSScale('Make a notes app')).toBe(false)
  })

  it('does not treat a single-purpose app that merely has a dashboard screen as SaaS-scale', () => {
    expect(
      detectSaaSScale(
        'Build a production-ready Expense Tracker app with dashboard, add/edit/delete expenses, categories, CSV export, and localStorage.'
      )
    ).toBe(false)
  })
})

describe('detectEntities', () => {
  it('extracts known entities from the prompt', () => {
    const e = detectEntities('CRM with contacts, deals and invoices')
    expect(e).toEqual(expect.arrayContaining(['contacts', 'deals', 'invoices']))
  })

  it('falls back to a default product surface for a vague CRM prompt', () => {
    const e = detectEntities('Build me a CRM')
    expect(e.length).toBeGreaterThanOrEqual(3)
  })
})

describe('inferSaaSScaleBlueprint', () => {
  it('generates a 50+ file CRM plan organized by feature', () => {
    const bp = inferSaaSScaleBlueprint(
      'Build a CRM with contacts, deals, tasks, reports and invoices'
    )
    expect(bp.productType).toBe('crm')
    expect(bp.files.length).toBeGreaterThanOrEqual(50)
    // foundation present
    expect(bp.files.some((f) => f.path === 'src/App.tsx')).toBe(true)
    expect(bp.files.some((f) => f.path === 'src/routes/router.tsx')).toBe(true)
    // per-entity feature files present
    expect(bp.files.some((f) => /features\/contacts\/ContactPage\.tsx/.test(f.path))).toBe(true)
    expect(bp.files.some((f) => /services\/ContactService\.ts/.test(f.path))).toBe(true)
  })

  it('never exceeds the SaaS file ceiling', () => {
    const bp = inferSaaSScaleBlueprint(
      'Enterprise platform with contacts leads deals customers accounts invoices payments orders products tickets tasks projects users teams reports campaigns subscriptions'
    )
    expect(bp.files.length).toBeLessThanOrEqual(150)
  })
})

describe('planSaaSScaleGeneration', () => {
  it('produces a dependency-ordered chunk plan with foundation first', () => {
    const plan = planSaaSScaleGeneration(
      'Build a CRM with contacts, deals, tasks, reports'
    )
    expect(plan.useChunkedGeneration).toBe(true)
    expect(plan.chunkPlan.chunks[0].kind).toBe('foundation')
    expect(plan.chunkPlan.oversized).toBe(false)

    // foundation precedes any feature chunk
    const firstFeature = plan.chunkPlan.chunks.findIndex((c) => c.kind === 'feature' || c.kind === 'route')
    const foundationIdx = plan.chunkPlan.chunks.findIndex((c) => c.kind === 'foundation')
    expect(foundationIdx).toBeLessThan(firstFeature)

    // every planned file is placed in exactly one chunk
    const placed = plan.chunkPlan.chunks.flatMap((c) => c.files)
    expect(new Set(placed).size).toBe(plan.blueprint.files.length)
  })
})
