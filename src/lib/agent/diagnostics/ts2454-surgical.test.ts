import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { classifyTsRepairDiagnostic } from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  isTs2454Diagnostic,
  tryBuildTs2454SurgicalPatch,
} from '@/lib/agent/diagnostics/ts2454-surgical'

const BROKEN_APPLY_PENDING = `import { useCallback, useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  const [stored, setStored] = useState<number | null>(null)
  const [pendingOp, setPendingOp] = useState<'+' | null>(null)

  const applyPending = useCallback(
    (next: number) => {
      let result;
      switch (pendingOp) {
        case '+':
          result = (stored ?? 0) + next
          break
      }
      setDisplay(String(result))
    },
    [stored, pendingOp]
  )

  return <div className="calc-shell">{display}</div>
}
`

describe('ts2454-surgical', () => {
  it('classifies TS2454 with used_before_assigned hint', () => {
    const c = classifyTsRepairDiagnostic({
      id: '1',
      severity: 'error',
      message: "Variable 'result' is used before being assigned.",
      tsCode: 'TS2454',
      file: 'src/App.tsx',
      line: 46,
      source: 'build',
      raw: '',
    })
    expect(c.kind).toBe('used_before_assigned')
    expect(c.hint).toContain('fullContent')
  })

  it('detects TS2454 diagnostic', () => {
    expect(
      isTs2454Diagnostic({
        id: '1',
        severity: 'error',
        message: "Variable 'result' is used before being assigned.",
        tsCode: 'TS2454',
        source: 'build',
        raw: '',
      })
    ).toBe(true)
  })

  it('initializes let result before switch', () => {
    const errLine = BROKEN_APPLY_PENDING.split('\n').findIndex((l) =>
      l.includes('setDisplay(String(result))')
    )
    const patch = tryBuildTs2454SurgicalPatch({
      fileContent: BROKEN_APPLY_PENDING,
      line: errLine + 1,
      variableName: 'result',
    })
    expect(patch?.find.trim()).toBe('let result;')
    expect(patch?.replace.trim()).toBe('let result = next')
  })

  it('fixed App.tsx has no TS2454 under strict TypeScript check', () => {
    const errLine = BROKEN_APPLY_PENDING.split('\n').findIndex((l) =>
      l.includes('setDisplay(String(result))')
    )
    const patch = tryBuildTs2454SurgicalPatch({
      fileContent: BROKEN_APPLY_PENDING,
      line: errLine + 1,
      variableName: 'result',
    })
    expect(patch).not.toBeNull()
    const fixed = BROKEN_APPLY_PENDING.replace(patch!.find, patch!.replace)
    expect(fixed).toContain('let result = next')

    const dir = mkdtempSync(join(tmpdir(), 'blai-ts2454-'))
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
      types: [],
    })
    const diags = ts.getPreEmitDiagnostics(program)
    const ts2454 = diags.filter((d) => d.code === 2454)
    expect(ts2454).toHaveLength(0)
  })
})
