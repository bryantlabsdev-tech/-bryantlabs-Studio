import { describe, expect, it } from 'vitest'
import { classifyTsRepairDiagnostic } from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  repairTs2872Line,
  tryBuildTs2872SurgicalPatch,
} from '@/lib/agent/diagnostics/ts2872-surgical'

describe('ts2872-surgical', () => {
  it('classifies TS2872 with surgical hint', () => {
    const c = classifyTsRepairDiagnostic({
      id: '1',
      severity: 'error',
      message: 'This kind of expression is always truthy.',
      tsCode: 'TS2872',
      file: 'src/App.tsx',
      line: 68,
      source: 'build',
      raw: '',
    })
    expect(c.kind).toBe('always_truthy')
    expect(c.hint).toContain('fullContent')
  })

  it('rewrites string || to ??', () => {
    const r = repairTs2872Line("  const x = display || '0'")
    expect(r.repaired).toBe(true)
    expect(r.line).toBe("  const x = display ?? '0'")
  })

  it('builds surgical patch at reported line', () => {
    const content = `line1
  const x = display || '0'
line3`
    const patch = tryBuildTs2872SurgicalPatch({ fileContent: content, line: 2 })
    expect(patch?.find).toBe("  const x = display || '0'")
    expect(patch?.replace).toBe("  const x = display ?? '0'")
  })
})
