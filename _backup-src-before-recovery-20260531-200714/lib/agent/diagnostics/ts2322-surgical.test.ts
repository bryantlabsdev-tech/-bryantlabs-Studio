import { describe, expect, it } from 'vitest'
import { classifyTsRepairDiagnostic } from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  applyAllTs2322SurgicalPatches,
  isJsxSourceLine,
  tryBuildTs2322LineEdit,
} from '@/lib/agent/diagnostics/ts2322-surgical'
import {
  buildTargetedRepairNoMatchingFindError,
  shouldAbortTargetedTs2322FindLoop,
} from '@/lib/agent/targeted-surgical-edit'
import { isTypescriptOnlySurgicalEdit } from '@/lib/agent/jsx-edit-strategy'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import type { AgentPatch } from '@/types/agent'

describe('TS2322 surgical repair', () => {
  it('classifies TS2322 as type_assignment_mismatch with source/target types', () => {
    const c = classifyTsRepairDiagnostic({
      id: '1',
      severity: 'error',
      message: "Type 'string' is not assignable to type 'number'.",
      tsCode: 'TS2322',
      file: 'src/App.tsx',
      line: 42,
      column: 7,
      source: 'build',
      raw: '',
    })
    expect(c.kind).toBe('type_assignment_mismatch')
    expect(c.sourceType).toBe('string')
    expect(c.targetType).toBe('number')
    expect(c.tsCode).toBe('TS2322')
    expect(c.line).toBe(42)
  })

  it('fixes string assigned to number display useState', () => {
    const before = `export default function App() {
  const [display, setDisplay] = useState<number>(0)
  return null
}`
    const edit = tryBuildTs2322LineEdit(before, {
      line: 2,
      message: "Type 'string' is not assignable to type 'number'.",
      sourceType: 'string',
      targetType: 'number',
    })
    expect(edit).not.toBeNull()
    const batch = applyAllTs2322SurgicalPatches(before, [
      {
        line: 2,
        message: "Type 'string' is not assignable to type 'number'.",
        sourceType: 'string',
        targetType: 'number',
      },
    ])
    expect(batch?.content).toContain("useState('0')")
    expect(batch?.content).not.toContain('useState<number>')
  })

  it('wraps setDisplay(number) when display state is string', () => {
    const before = `export default function App() {
  const [display, setDisplay] = useState('0')
  const apply = (result: number) => {
    setDisplay(result)
  }
  return null
}`
    const edit = tryBuildTs2322LineEdit(before, {
      line: 4,
      message: "Type 'number' is not assignable to type 'string'.",
      sourceType: 'number',
      targetType: 'string',
    })
    expect(edit?.replace).toContain('setDisplay(String(result))')

    const batch = applyAllTs2322SurgicalPatches(before, [
      {
        line: 4,
        message: "Type 'number' is not assignable to type 'string'.",
        sourceType: 'number',
        targetType: 'string',
      },
    ])
    expect(batch?.content).toContain('setDisplay(String(result))')
  })

  it('typescript-only surgical edit is not JSX', () => {
    const before = `const [display, setDisplay] = useState<number>(0)
return <div style={{ color: 'red' }}>{display}</div>`
    expect(isJsxSourceLine('  setDisplay(result)')).toBe(false)
    expect(
      isTypescriptOnlySurgicalEdit(
        '    setDisplay(result)',
        '    setDisplay(String(result))',
        4,
        before.split('\n').join('\n')
      )
    ).toBe(true)
  })

  it('jsx inline-style validation does not block non-JSX TS validation mode', () => {
    const before = `export default function App() {
  const [display, setDisplay] = useState<number>(0)
  return <div style={{ padding: 1 }}>{display}</div>
}`
    const after = before.replace(
      'useState<number>(0)',
      "useState('0')"
    )
    const patch: AgentPatch = {
      id: 'p1',
      path: 'src/App.tsx',
      action: 'update',
      kind: 'find_replace',
      content: after,
      beforeContent: before,
      summary: 'fix',
    }
    const withJsxScope = validatePatchDetailed(patch, { beforeContent: before })
    const tsOnly = validatePatchDetailed(patch, {
      beforeContent: before,
      typescriptOnlyValidation: true,
    })
    const jsxSubtree = withJsxScope.filter((d) => d.code === 'jsx_unbalanced')
    const tsOnlySubtree = tsOnly.filter((d) => d.code === 'jsx_unbalanced')
    expect(tsOnlySubtree.length).toBeLessThanOrEqual(jsxSubtree.length)
  })

  it('aborts after 3 find misses with structured error', () => {
    expect(
      shouldAbortTargetedTs2322FindLoop({
        tsCode: 'TS2322',
        findMatched: false,
        failureCount: 3,
      })
    ).toBe(true)
    const msg = buildTargetedRepairNoMatchingFindError({
      path: 'src/App.tsx',
      tsCode: 'TS2322',
      line: 42,
      lineText: '    setDisplay(result)',
      failureCount: 3,
    })
    expect(msg).toContain('targeted_repair_no_matching_find')
    expect(msg).toContain('errorLine:')
    expect(msg).toContain('suggestedPatch:')
  })
})
