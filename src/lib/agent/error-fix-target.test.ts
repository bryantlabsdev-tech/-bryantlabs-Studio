import { describe, expect, it } from 'vitest'
import { constrainPlanToErrorFixTargets } from '@/lib/agent/error-fix-target'
import type { AgentPlan } from '@/types/agent'
import type { IndexedPathCatalog } from '@/lib/agent/paths'

function mockCatalog(paths: string[]): IndexedPathCatalog {
  const pathSet = new Set(paths)
  return {
    projectId: 'p',
    entries: paths.map((p) => ({
      pathId: p,
      path: p,
      name: p.split('/').pop()!,
      extension: 'tsx',
    })),
    pathSet,
    byBasename: new Map(),
    byNormalized: new Map(paths.map((p) => [p, p])),
  }
}

describe('constrainPlanToErrorFixTargets', () => {
  it('lists all batch files in filesLikelyChanged', () => {
    const plan: AgentPlan = {
      summary: 'x',
      steps: [],
      filesLikelyChanged: [{ path: 'src/App.tsx', reason: 'x', risk: 'low' }],
      risks: [],
      approvalQuestion: '?',
    }
    const targets = [
      { filePath: 'src/A.tsx' },
      { filePath: 'src/B.tsx' },
      { filePath: 'src/shared/api.ts' },
    ]
    const out = constrainPlanToErrorFixTargets(plan, targets, mockCatalog(targets.map((t) => t.filePath)))
    expect(out.filesLikelyChanged.map((f) => f.path)).toEqual(
      expect.arrayContaining(['src/A.tsx', 'src/B.tsx', 'src/shared/api.ts'])
    )
    expect(out.filesLikelyChanged).toHaveLength(3)
  })
})
