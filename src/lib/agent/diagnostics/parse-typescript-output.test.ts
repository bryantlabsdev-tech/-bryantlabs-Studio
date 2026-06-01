import { describe, it, expect } from 'vitest'
import {
  parseTypeScriptDiagnosticsFromText,
  mergeStructuredDiagnostics,
} from '@/lib/agent/diagnostics/parse-typescript-output'
import {
  classifyTsRepairDiagnostic,
  normalizeTsErrorSignature,
} from '@/lib/agent/diagnostics/typescript-repair-strategy'
import type { StructuredDiagnostic } from '@/types/agent-run'

const FIXTURE = `
src/App.tsx(12,18): error TS7006: Parameter 'value' implicitly has an 'any' type.
src/App.tsx(14,22): error TS7006: Parameter 'operator' implicitly has an 'any' type.
src/App.tsx(28,9): error TS18048: 'result' is possibly 'undefined'.
src/App.tsx(3,10): error TS2451: Cannot redeclare block-scoped variable 'App'.
src/App.tsx(45,1): error TS1128: Declaration or statement expected.
`

describe('parse-typescript-output', () => {
  it('parses tsc lines with file, line, column, and TS code', () => {
    const diags = parseTypeScriptDiagnosticsFromText(FIXTURE, 'build')
    expect(diags.length).toBeGreaterThanOrEqual(4)
    const valueErr = diags.find((d) => d.message.includes("'value'"))
    expect(valueErr?.file).toBe('src/App.tsx')
    expect(valueErr?.line).toBe(12)
    expect(valueErr?.column).toBe(18)
    expect(valueErr?.tsCode).toBe('TS7006')
  })

  it('classifies common calculator TS errors', () => {
    const diags = parseTypeScriptDiagnosticsFromText(FIXTURE, 'build')
    const implicit = diags.find((d) => d.tsCode === 'TS7006' && d.message.includes('value'))
    expect(classifyTsRepairDiagnostic(implicit!).kind).toBe('implicit_any_parameter')
    expect(classifyTsRepairDiagnostic(implicit!).symbol).toBe('value')

    const undef = diags.find((d) => d.tsCode === 'TS18048')
    expect(classifyTsRepairDiagnostic(undef!).kind).toBe('possibly_undefined')
    expect(classifyTsRepairDiagnostic(undef!).symbol).toBe('result')

    const dup = diags.find((d) => /already been declared|redeclare/i.test(d.message))
    expect(classifyTsRepairDiagnostic(dup!).kind).toBe('duplicate_declaration')
  })

  it('builds stable error signatures', () => {
    const diags = parseTypeScriptDiagnosticsFromText(FIXTURE, 'build')
    const a = normalizeTsErrorSignature(diags)
    const b = normalizeTsErrorSignature(diags)
    expect(a).toBe(b)
    expect(a).toContain('TS7006')
  })

  it('ignores TS6231 phantom path resolution noise', () => {
    const diags = parseTypeScriptDiagnosticsFromText(
      "error TS6231: Could not resolve the path 'build' with the extensions: '.ts', '.tsx'.",
      'build'
    )
    expect(diags).toEqual([])
  })

  it('merges diagnostics without duplicates', () => {
    const a: StructuredDiagnostic[] = [
      {
        id: '1',
        file: 'src/App.tsx',
        line: 1,
        severity: 'error',
        message: 'old vague message',
        source: 'build',
        raw: 'old',
      },
    ]
    const b = parseTypeScriptDiagnosticsFromText(
      "src/App.tsx(1,1): error TS7006: Parameter 'value' implicitly has an 'any' type.",
      'build'
    )
    const merged = mergeStructuredDiagnostics(a, b)
    expect(merged.some((d) => d.tsCode === 'TS7006')).toBe(true)
  })
})
