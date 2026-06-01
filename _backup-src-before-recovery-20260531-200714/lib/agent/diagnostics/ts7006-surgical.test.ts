import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { classifyTsRepairDiagnostic } from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  buildTargetedTsRepairRetryPrompt,
  parseTargetedRepairContext,
} from '@/lib/agent/targeted-surgical-edit'
import { buildTargetedRepairObjective } from '@/lib/agent/targeted-error-repair'
import {
  applyAllTs7006SurgicalPatches,
  collectTs7006DiagnosticsForFile,
  inferTs7006ParameterType,
  isTs7006Diagnostic,
  parseTs7006DiagnosticsFromObjective,
  tryBuildTs7006SurgicalPatch,
} from '@/lib/agent/diagnostics/ts7006-surgical'
import type { StructuredDiagnostic } from '@/types/agent-run'

const BROKEN_IMPLICIT_ANY = `import { useCallback, useEffect, useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')

  const inputDigit = (value) => {
    setDisplay(String(value))
  }

  const applyOperator = (operator) => {
    setDisplay(operator)
  }

  const onWindowKey = useCallback((event) => {
    if (event.key === 'Escape') setDisplay('0')
  }, [])

  useEffect(() => {
    window.addEventListener('keydown', onWindowKey)
    return () => window.removeEventListener('keydown', onWindowKey)
  }, [onWindowKey])

  return (
    <div className="calc-shell" onKeyDown={(event) => inputDigit(event.key)}>
      {display}
    </div>
  )
}
`

function lineOf(source: string, needle: string): number {
  const idx = source.split('\n').findIndex((l) => l.includes(needle))
  expect(idx).toBeGreaterThanOrEqual(0)
  return idx + 1
}

describe('ts7006-surgical', () => {
  it('classifies TS7006 as implicit_any_parameter strategy', () => {
    const c = classifyTsRepairDiagnostic({
      id: '1',
      severity: 'error',
      message: "Parameter 'value' implicitly has an 'any' type.",
      tsCode: 'TS7006',
      file: 'src/App.tsx',
      line: 7,
      source: 'build',
      raw: '',
    })
    expect(c.kind).toBe('implicit_any_parameter')
    expect(c.symbol).toBe('value')
    expect(c.hint).toContain('parameter types')
  })

  it('TS7006 retry prompt mentions parameter types, not TS2454 assignment', () => {
    const prompt = buildTargetedTsRepairRetryPrompt({
      tsCode: 'TS7006',
      line: 7,
      parameterName: 'value',
      message: "Parameter 'value' implicitly has an 'any' type.",
    })
    expect(prompt).toContain('Add explicit parameter types to the named parameters')
    expect(prompt).toContain('find+replace only')
    expect(prompt).not.toContain('assigned before use')
    expect(prompt).not.toContain('TS2454')
  })

  it('parses TS7006 context from targeted repair objective', () => {
    const diags: StructuredDiagnostic[] = [
      {
        id: '1',
        file: 'src/App.tsx',
        line: 7,
        severity: 'error',
        message: "Parameter 'value' implicitly has an 'any' type.",
        tsCode: 'TS7006',
        source: 'build',
        raw: '',
      },
    ]
    const objective = buildTargetedRepairObjective('Calculator', diags)
    const ctx = parseTargetedRepairContext(objective)
    expect(ctx.tsCode).toBe('TS7006')
    expect(ctx.line).toBe(7)
    expect(ctx.parameterName).toBe('value')
    expect(
      buildTargetedTsRepairRetryPrompt({
        line: ctx.line,
        tsCode: ctx.tsCode,
        parameterName: ctx.parameterName,
        message: ctx.message,
      })
    ).toContain('Add explicit parameter types')
  })

  it('detects TS7006 diagnostic', () => {
    expect(
      isTs7006Diagnostic({
        id: '1',
        severity: 'error',
        message: "Parameter 'operator' implicitly has an 'any' type.",
        tsCode: 'TS7006',
        source: 'build',
        raw: '',
      })
    ).toBe(true)
  })

  it('deterministic repair patches value, operator, and event', () => {
    const valueLine = lineOf(BROKEN_IMPLICIT_ANY, 'const inputDigit = (value)')
    const opLine = lineOf(BROKEN_IMPLICIT_ANY, 'const applyOperator = (operator)')
    const windowKeyLine = lineOf(BROKEN_IMPLICIT_ANY, 'const onWindowKey = useCallback((event)')
    const jsxKeyLine = lineOf(BROKEN_IMPLICIT_ANY, 'onKeyDown={(event)')

    const valuePatch = tryBuildTs7006SurgicalPatch({
      fileContent: BROKEN_IMPLICIT_ANY,
      line: valueLine,
      parameterName: 'value',
      message: "Parameter 'value' implicitly has an 'any' type.",
    })
    expect(valuePatch?.replace).toContain('(value: string)')

    const opPatch = tryBuildTs7006SurgicalPatch({
      fileContent: BROKEN_IMPLICIT_ANY,
      line: opLine,
      parameterName: 'operator',
      message: "Parameter 'operator' implicitly has an 'any' type.",
    })
    expect(opPatch?.replace).toContain('(operator: string)')

    const windowPatch = tryBuildTs7006SurgicalPatch({
      fileContent: BROKEN_IMPLICIT_ANY,
      line: windowKeyLine,
      parameterName: 'event',
      message: "Parameter 'event' implicitly has an 'any' type.",
    })
    expect(windowPatch?.replace).toMatch(/\(event:\s*KeyboardEvent\)/)

    const jsxPatch = tryBuildTs7006SurgicalPatch({
      fileContent: BROKEN_IMPLICIT_ANY,
      line: jsxKeyLine,
      parameterName: 'event',
      message: "Parameter 'event' implicitly has an 'any' type.",
    })
    expect(jsxPatch?.replace).toMatch(/event:\s*React\.KeyboardEvent/)
  })

  it('applies all TS7006 parameters in one pass', () => {
    const diags = [
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'const inputDigit = (value)'),
        message: "Parameter 'value' implicitly has an 'any' type.",
        parameterName: 'value',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'const applyOperator = (operator)'),
        message: "Parameter 'operator' implicitly has an 'any' type.",
        parameterName: 'operator',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'useCallback((event)'),
        message: "Parameter 'event' implicitly has an 'any' type.",
        parameterName: 'event',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'onKeyDown={(event)'),
        message: "Parameter 'event' implicitly has an 'any' type.",
        parameterName: 'event',
      },
    ]
    const batch = applyAllTs7006SurgicalPatches(BROKEN_IMPLICIT_ANY, diags)
    expect(batch?.edits).toHaveLength(4)
    expect(batch?.content).toContain('(value: string)')
    expect(batch?.content).toContain('(operator: string)')
    expect(batch?.content).toMatch(/event:\s*KeyboardEvent\)/)
    expect(batch?.content).toMatch(/event:\s*React\.KeyboardEvent\)/)
  })

  it('collectTs7006DiagnosticsForFile merges objective and structured diagnostics', () => {
    const merged = collectTs7006DiagnosticsForFile('src/App.tsx', {
      objective: "- src/App.tsx:7 [TS7006] Parameter 'value' implicitly has an 'any' type.",
      structured: [
        {
          id: '2',
          file: 'src/App.tsx',
          line: 15,
          severity: 'error',
          message: "Parameter 'operator' implicitly has an 'any' type.",
          tsCode: 'TS7006',
          source: 'build',
          raw: '',
        },
      ],
    })
    expect(merged).toHaveLength(2)
  })

  it('infers KeyboardEvent for window keydown and JSX keyboard type for onKeyDown', () => {
    const lines = BROKEN_IMPLICIT_ANY.split('\n')
    const windowIdx = lines.findIndex((l) => l.includes('useCallback((event)'))
    const jsxIdx = lines.findIndex((l) => l.includes('onKeyDown={(event)'))
    expect(inferTs7006ParameterType('event', BROKEN_IMPLICIT_ANY, windowIdx)).toBe(
      'KeyboardEvent'
    )
    expect(inferTs7006ParameterType('event', BROKEN_IMPLICIT_ANY, jsxIdx)).toBe(
      'React.KeyboardEvent'
    )
  })

  it('fixed App.tsx has no TS7006 under strict TypeScript check', () => {
    const diags = [
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'const inputDigit = (value)'),
        message: "Parameter 'value' implicitly has an 'any' type.",
        parameterName: 'value',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'const applyOperator = (operator)'),
        message: "Parameter 'operator' implicitly has an 'any' type.",
        parameterName: 'operator',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'useCallback((event)'),
        message: "Parameter 'event' implicitly has an 'any' type.",
        parameterName: 'event',
      },
      {
        line: lineOf(BROKEN_IMPLICIT_ANY, 'onKeyDown={(event)'),
        message: "Parameter 'event' implicitly has an 'any' type.",
        parameterName: 'event',
      },
    ]
    const batch = applyAllTs7006SurgicalPatches(BROKEN_IMPLICIT_ANY, diags)
    expect(batch).not.toBeNull()
    let fixed = batch!.content
    if (/\bReact\.KeyboardEvent\b/.test(fixed) && !/import\s+React\s+from/.test(fixed)) {
      fixed = `import React from 'react'\n${fixed}`
    }

    const dir = mkdtempSync(join(tmpdir(), 'blai-ts7006-'))
    mkdirSync(join(dir, 'src'), { recursive: true })
    const appPath = join(dir, 'src', 'App.tsx')
    writeFileSync(appPath, fixed)

    const program = ts.createProgram([appPath], {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: ['react', 'react-dom'],
    })
    const tscDiags = ts.getPreEmitDiagnostics(program)
    const ts7006 = tscDiags.filter((d) => d.code === 7006)
    expect(ts7006).toHaveLength(0)
  })
})
