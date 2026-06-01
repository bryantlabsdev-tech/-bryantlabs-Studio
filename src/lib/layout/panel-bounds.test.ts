import { describe, expect, it } from 'vitest'
import {
  clampAgentPanelWidth,
  clampRightPanelWidth,
  computeAgentPanelBounds,
  getRightPanelBounds,
} from '@/lib/layout/panel-bounds'

describe('panel-bounds', () => {
  it('allows agent panel up to 45% on desktop', () => {
    const { max } = computeAgentPanelBounds(1400, true)
    expect(max).toBe(630)
  })

  it('clamps agent width into desktop bounds', () => {
    const { min, max } = computeAgentPanelBounds(1400, true)
    expect(clampAgentPanelWidth(50)).toBeGreaterThanOrEqual(min)
    expect(clampAgentPanelWidth(9999)).toBeLessThanOrEqual(max)
  })

  it('keeps explorer between 220 and 320', () => {
    const { min, max } = getRightPanelBounds()
    expect(min).toBe(220)
    expect(max).toBe(320)
    expect(clampRightPanelWidth(400)).toBe(320)
  })
})
