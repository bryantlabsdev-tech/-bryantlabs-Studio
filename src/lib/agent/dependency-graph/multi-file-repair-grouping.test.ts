import { describe, expect, it } from 'vitest'
import {
  groupDiagnosticsByRootCause,
  nextRepairBatch,
  repairBatchSignature,
} from '@/lib/agent/dependency-graph/multi-file-repair-grouping'
import { buildProjectDependencyGraph } from '@/lib/agent/dependency-graph/project-dependency-graph'
import type { StructuredDiagnostic } from '@/types/agent-run'

function diag(partial: Partial<StructuredDiagnostic>): StructuredDiagnostic {
  return {
    id: Math.random().toString(36),
    severity: 'error',
    message: '',
    source: 'build',
    raw: '',
    ...partial,
  }
}

describe('groupDiagnosticsByRootCause', () => {
  it('groups missing-module errors by specifier across importers', () => {
    const diags = [
      diag({ file: 'src/A.tsx', tsCode: 'TS2307', message: `Cannot find module './shared/api'.` }),
      diag({ file: 'src/B.tsx', tsCode: 'TS2307', message: `Cannot find module './shared/api'.` }),
    ]
    const groups = groupDiagnosticsByRootCause(diags)
    const missing = groups.find((g) => g.rootCause === 'missing_module')!
    expect(missing).toBeDefined()
    expect(missing.files).toEqual(expect.arrayContaining(['src/A.tsx', 'src/B.tsx']))
    expect(missing.diagnostics).toHaveLength(2)
  })

  it('groups type errors per file and prioritizes missing_module first', () => {
    const diags = [
      diag({ file: 'src/A.tsx', tsCode: 'TS2322', message: `Type 'number' is not assignable to type 'string'.` }),
      diag({ file: 'src/A.tsx', tsCode: 'TS7006', message: `Parameter 'x' implicitly has an 'any' type.` }),
      diag({ file: 'src/B.tsx', tsCode: 'TS2307', message: `Cannot find module './m'.` }),
    ]
    const groups = groupDiagnosticsByRootCause(diags)
    expect(groups[0].rootCause).toBe('missing_module')
    const typeGroup = groups.find((g) => g.rootCause === 'type_error')!
    expect(typeGroup.files).toEqual(['src/A.tsx'])
    expect(typeGroup.diagnostics).toHaveLength(2)
  })

  it('pulls in dependents for non-missing-module groups when graph is provided', () => {
    const files = {
      'src/lib/util.ts': `export const util = 1`,
      'src/App.tsx': `import { util } from './lib/util'\nexport default function App(){return null}`,
    }
    const graph = buildProjectDependencyGraph(files)
    const diags = [
      diag({ file: 'src/lib/util.ts', tsCode: 'TS2322', message: `not assignable` }),
    ]
    const groups = groupDiagnosticsByRootCause(diags, graph)
    const g = groups.find((x) => x.rootCause === 'type_error')!
    expect(g.files).toEqual(expect.arrayContaining(['src/lib/util.ts', 'src/App.tsx']))
  })
})

describe('nextRepairBatch / repairBatchSignature', () => {
  it('returns the highest-priority group as the next batch', () => {
    const diags = [
      diag({ file: 'src/A.tsx', tsCode: 'TS2322', message: `not assignable` }),
      diag({ file: 'src/B.tsx', tsCode: 'TS2307', message: `Cannot find module './m'.` }),
    ]
    const batch = nextRepairBatch(diags)
    expect(batch?.rootCause).toBe('missing_module')
  })

  it('produces a stable signature for repeated-failure detection', () => {
    const diags = [
      diag({ file: 'src/A.tsx', tsCode: 'TS2322', message: `not assignable` }),
      diag({ file: 'src/B.tsx', tsCode: 'TS2307', message: `Cannot find module './m'.` }),
    ]
    const sig1 = repairBatchSignature(diags)
    const sig2 = repairBatchSignature([...diags].reverse())
    expect(sig1).toBe(sig2)
    expect(sig1).toContain('missing_module')
  })
})
