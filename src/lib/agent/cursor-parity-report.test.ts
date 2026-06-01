import { describe, expect, it } from 'vitest'
import {
  formatCursorParityReport,
  greenfieldSuccessParityDimensions,
  scoreCursorParity,
} from '@/lib/agent/cursor-parity-report'

describe('cursor-parity-report', () => {
  it('scores full greenfield success at 100', () => {
    expect(scoreCursorParity(greenfieldSuccessParityDimensions())).toBe(100)
  })

  it('formats report with cursorParityScore=100', () => {
    const line = formatCursorParityReport(greenfieldSuccessParityDimensions())
    expect(line).toContain('cursorParityScore=100')
    expect(line).toContain('planning=true')
    expect(line).toContain('autonomousUntilDone=true')
  })
})
