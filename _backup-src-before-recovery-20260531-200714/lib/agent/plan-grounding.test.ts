import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import {
  componentTokenFromPath,
  isInferredComponentPath,
} from '@/lib/agent/plan-grounding'
import {
  groundAgentPlan,
  groundAgentPlanAsync,
  resolveIndexedPath,
  validateProposedNewFilePath,
} from '@/lib/agent/paths'
import type { AgentPlan } from '@/types/agent'

vi.mock('@/lib/agent/retrieval-context', () => ({
  rankRetrievalHits: vi.fn(async () => [
    { path: 'src/App.tsx', score: 12, snippet: 'useState counter', source: 'keyword' as const },
  ]),
}))

function catalog(paths: string[]): IndexedPathCatalog {
  const entries = paths.map((path) => ({
    pathId: path,
    path,
    name: path.split('/').pop() ?? path,
    extension: path.split('.').pop() ?? '',
  }))
  return {
    projectId: 'p1',
    entries,
    pathSet: new Set(paths),
    byBasename: new Map(paths.map((p) => [p.split('/').pop()!, [p]])),
    byNormalized: new Map(paths.map((p) => [p, p])),
  }
}

describe('plan path grounding', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('detects inferred component paths', () => {
    expect(isInferredComponentPath('src/Counter.tsx')).toBe(true)
    expect(componentTokenFromPath('src/App.tsx')).toBe('App')
  })

  it('case 1: counter task maps to src/App.tsx not src/Counter.tsx', async () => {
    const cat = catalog(['src/App.tsx', 'src/main.tsx'])
    const draft: AgentPlan = {
      summary: 'Add reset',
      steps: [{ order: 1, title: 'Edit', description: 'counter', files: ['src/Counter.tsx'] }],
      filesLikelyChanged: [
        { path: 'src/Counter.tsx', reason: 'counter component', risk: 'low' },
      ],
      risks: [],
      approvalQuestion: 'ok?',
    }

    const { plan, remapped } = await groundAgentPlanAsync(
      draft,
      cat,
      'p1',
      'add a reset button to the counter'
    )

    expect(plan.filesLikelyChanged.some((f) => f.path === 'src/App.tsx')).toBe(true)
    expect(plan.filesLikelyChanged.every((f) => f.path !== 'src/Counter.tsx')).toBe(true)
    expect(remapped.some((m) => m.from === 'src/Counter.tsx' && m.to === 'src/App.tsx')).toBe(
      true
    )
    expect(plan.steps.every((s) => !s.files.includes('src/Counter.tsx'))).toBe(true)
  })

  it('case 2: allows real src/components/Counter.tsx when indexed', () => {
    const cat = catalog(['src/components/Counter.tsx', 'src/App.tsx'])
    const draft: AgentPlan = {
      summary: 'Edit counter',
      steps: [
        {
          order: 1,
          title: 'x',
          description: '',
          files: ['src/components/Counter.tsx'],
        },
      ],
      filesLikelyChanged: [
        { path: 'src/components/Counter.tsx', reason: 'counter ui', risk: 'low' },
      ],
      risks: [],
      approvalQuestion: 'ok?',
    }

    const { plan, hasNotFound } = groundAgentPlan(draft, cat, { strict: true })
    expect(hasNotFound).toBe(false)
    expect(plan.filesLikelyChanged[0]?.path).toBe('src/components/Counter.tsx')
  })

  it('case 3: newFile required for paths not in index', () => {
    const cat = catalog(['src/App.tsx'])
    const check = validateProposedNewFilePath('src/Counter.tsx', cat)
    expect(check.ok).toBe(true)

    const draft: AgentPlan = {
      summary: 'New module',
      steps: [],
      filesLikelyChanged: [
        { path: 'src/Counter.tsx', reason: 'new', risk: 'low', newFile: true },
      ],
      risks: [],
      approvalQuestion: 'ok?',
    }
    const { plan, hasNotFound } = groundAgentPlan(draft, cat, { strict: true })
    expect(hasNotFound).toBe(false)
    expect(plan.filesLikelyChanged[0]?.newFile).toBe(true)
    expect(plan.filesLikelyChanged[0]?.path).toBe('src/Counter.tsx')
  })

  it('case 4: strict mode does not fuzzy-map Counter.tsx to App.tsx', () => {
    const cat = catalog(['src/App.tsx'])
    const resolved = resolveIndexedPath('src/Counter.tsx', cat, { strict: true })
    expect(resolved.resolvedPath).toBeNull()
    expect(resolved.pathConfidence).toBe('NOT FOUND')
  })

  it('lenient fuzzy mode may still infer (non-plan callers only)', () => {
    const cat = catalog(['src/App.tsx'])
    const resolved = resolveIndexedPath('src/Counter.tsx', cat, { strict: false })
    expect(resolved.resolvedPath).toBeNull()
  })
})
