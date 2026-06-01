import { describe, it, expect } from 'vitest'
import {
  classifyTypeScriptError,
  buildTargetedRepairObjective,
} from '@/lib/agent/targeted-error-repair'
import type { StructuredDiagnostic } from '@/types/agent-run'

describe('targeted-error-repair', () => {
  it('classifies implicit any', () => {
    const c = classifyTypeScriptError("Parameter 'x' implicitly has an 'any' type.")
    expect(c.kind).toBe('implicit_any_parameter')
  })

  it('classifies useState(null) issues', () => {
    const c = classifyTypeScriptError(
      "Argument of type 'number' is not assignable to parameter of type 'null'."
    )
    expect(c.kind).toBe('use_state_null')
  })

  it('classifies number vs empty string compare', () => {
    const c = classifyTypeScriptError(
      "This comparison appears to be unintentional because the types 'number' and 'string' have no overlap."
    )
    expect(c.kind).toBe('number_string_compare')
  })

  it('builds objective without full rewrite instructions', () => {
    const diags: StructuredDiagnostic[] = [
      {
        id: '1',
        file: 'src/App.tsx',
        line: 10,
        severity: 'error',
        message: "Parameter 'n' implicitly has an 'any' type.",
        source: 'dev-server',
        raw: "Parameter 'n' implicitly has an 'any' type.",
      },
    ]
    const obj = buildTargetedRepairObjective('Build a calculator app', diags)
    expect(obj).toContain('Do NOT use fullContent')
    expect(obj).toContain('src/App.tsx:10')
  })

  it('classifies duplicate App declaration', () => {
    const c = classifyTypeScriptError("Cannot redeclare block-scoped variable 'App'.")
    expect(c.kind).toBe('duplicate_declaration')
  })

  it('classifies TS2872 always truthy', () => {
    const c = classifyTypeScriptError('TS2872: This kind of expression is always truthy.')
    expect(c.kind).toBe('always_truthy')
    expect(c.tsCode).toBe('TS2872')
  })

  it('classifies TS2652 merged App default export', () => {
    const c = classifyTypeScriptError(
      "Merged declaration 'App' cannot include a default export declaration."
    )
    expect(c.kind).toBe('duplicate_declaration')
    expect(c.symbol).toBe('App')
  })
})
