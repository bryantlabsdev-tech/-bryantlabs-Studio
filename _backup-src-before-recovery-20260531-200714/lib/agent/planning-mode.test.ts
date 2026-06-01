import { describe, expect, it } from 'vitest'
import { inferPlanningMode } from '@/lib/agent/planning-mode'

describe('inferPlanningMode', () => {
  it('read_existing for narrow dashboard tweak', () => {
    expect(inferPlanningMode('Add a filter to the dashboard chart')).toBe('read_existing')
  })

  it('create_new for greenfield app build', () => {
    expect(
      inferPlanningMode('Build a production-ready mobile-first Gas Tracker app.')
    ).toBe('create_new')
  })
})
