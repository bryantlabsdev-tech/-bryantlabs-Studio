import { describe, it, expect } from 'vitest'
import type { StructuredDiagnostic } from '@/types/agent-run'
import { createEmptyTaskMemory } from '@/lib/agent/run-memory'
import {
  analyzeDiagnosticsForRepair,
  buildLineTargetedPatchBlock,
  computeRepairScore,
  isFullRegenerationAllowed,
  selectRepairStrategy,
  shouldBlockFullRegeneration,
} from '@/lib/agent/diagnostics/repair-strategy-selection'
import { noteRepairOutcome } from '@/lib/agent/diagnostics/repair-strategy-selection'
import { isRegenerationProhibited } from '@/lib/agent/diagnostics/repair-diagnostic-memory'

function diag(
  tsCode: string,
  message: string,
  line: number,
  file = 'src/App.tsx'
): StructuredDiagnostic {
  return {
    id: `d-${line}`,
    file,
    line,
    column: 18,
    tsCode,
    severity: 'error',
    message,
    source: 'build',
    raw: `${file}(${line},18): error ${tsCode}: ${message}`,
  }
}

const IMPLICIT_ANY_FIXTURE: StructuredDiagnostic[] = [
  diag("TS7006", "Parameter 'value' implicitly has an 'any' type.", 12),
  diag("TS7006", "Parameter 'op' implicitly has an 'any' type.", 14),
]

describe('repair-strategy-selection', () => {
  it('classifies TS7006 implicit any as low severity', () => {
    const a = analyzeDiagnosticsForRepair(IMPLICIT_ANY_FIXTURE)
    expect(a.allLowSeverity).toBe(true)
    expect(a.files).toEqual(['src/App.tsx'])
    expect(a.errorCount).toBe(2)
  })

  it('blocks full regeneration for low-severity typing errors', () => {
    const memory = createEmptyTaskMemory()
    expect(shouldBlockFullRegeneration(IMPLICIT_ANY_FIXTURE, memory)).toBe(true)
    expect(isFullRegenerationAllowed(IMPLICIT_ANY_FIXTURE, memory)).toBe(false)
    expect(selectRepairStrategy({ diags: IMPLICIT_ANY_FIXTURE, memory })).toBe(
      'targeted_patch'
    )
  })

  it('prefers targeted patch in repair score', () => {
    const score = computeRepairScore(IMPLICIT_ANY_FIXTURE)
    expect(score.preferTargetedPatch).toBe(true)
    expect(score.targetedPatchScore).toBeGreaterThan(score.regenerationScore)
  })

  it('line-targeted block cites file and line without full rewrite', () => {
    const block = buildLineTargetedPatchBlock(IMPLICIT_ANY_FIXTURE)
    expect(block).toContain('LINE-TARGETED PATCH MODE')
    expect(block).toContain('src/App.tsx:12')
    expect(block).toContain('value')
    expect(block).toContain('op')
    expect(block).not.toContain('fullContent')
  })

  it('prohibits regeneration after regen increases error count', () => {
    let memory = createEmptyTaskMemory()
    const before = IMPLICIT_ANY_FIXTURE
    const after = [
      ...IMPLICIT_ANY_FIXTURE,
      diag('TS2652', "Merged declaration 'App' cannot include a default export declaration.", 3),
    ]
    memory = noteRepairOutcome(memory, {
      beforeDiags: before,
      afterDiags: after,
      strategy: 'full_regeneration',
    })
    expect(isRegenerationProhibited(memory)).toBe(true)
    expect(isFullRegenerationAllowed(after, memory)).toBe(false)
  })
})
