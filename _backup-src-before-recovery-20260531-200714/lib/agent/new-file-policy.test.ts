import { describe, expect, it } from 'vitest'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import {
  classifyProposedPlanPath,
  isHallucinatedOutsideRepoPath,
  isValidNewFileExtension,
  repoParentDirectoryExists,
} from '@/lib/agent/new-file-policy'
import { groundAgentPlan, validateProposedNewFilePath } from '@/lib/agent/paths'
import type { AgentPlan } from '@/types/agent'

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

const UI_REBUILD_TASK =
  'Refactor the counter UI into separate components with increment, decrement, and reset buttons'

describe('new-file-policy', () => {
  it('allows valid React component creation under src/components', () => {
    const cat = catalog(['src/App.tsx', 'src/index.css', 'src/main.tsx'])
    const c = classifyProposedPlanPath(
      'src/components/IncrementButton.tsx',
      cat,
      UI_REBUILD_TASK
    )
    expect(c.kind).toBe('new_file')
    expect(c.suggestNewFile).toBe(true)
    expect(c.confidence).not.toBe('low')
  })

  it('allows valid CSS file creation', () => {
    const cat = catalog(['src/App.tsx', 'src/index.css'])
    const c = classifyProposedPlanPath('src/styles.css', cat, UI_REBUILD_TASK)
    expect(c.kind).toBe('new_file')
    expect(isValidNewFileExtension('src/styles.css')).toBe(true)
  })

  it('rejects hallucinated outside-repo paths', () => {
    expect(isHallucinatedOutsideRepoPath('../secrets.env')).toBe(true)
    expect(isHallucinatedOutsideRepoPath('backend/server.ts')).toBe(true)
    const cat = catalog(['src/App.tsx'])
    const c = classifyProposedPlanPath('api/v1/users.ts', cat, UI_REBUILD_TASK)
    expect(c.kind).toBe('reject')
  })

  it('rejects hallucinated backend/service paths under src', () => {
    const cat = catalog(['src/App.tsx'])
    const c = classifyProposedPlanPath(
      'src/services/UserApiClient.ts',
      cat,
      UI_REBUILD_TASK
    )
    expect(c.kind).toBe('reject')
    expect(c.reason).toMatch(/backend|service/i)
  })

  it('treats indexed paths as existing', () => {
    const cat = catalog(['src/App.tsx'])
    const c = classifyProposedPlanPath('src/App.tsx', cat, UI_REBUILD_TASK)
    expect(c.kind).toBe('existing')
  })

  it('repoParentDirectoryExists allows new src/components when src has files', () => {
    const cat = catalog(['src/App.tsx'])
    expect(repoParentDirectoryExists('src/components', cat)).toBe(true)
    expect(repoParentDirectoryExists('src', cat)).toBe(true)
  })
})

describe('groundAgentPlan new files', () => {
  it('accepts component files without newFile flag during UI refactor', () => {
    const cat = catalog(['src/App.tsx', 'src/index.css'])
    const draft: AgentPlan = {
      summary: 'Componentize buttons',
      steps: [
        {
          order: 1,
          title: 'Create buttons',
          description: 'extract',
          files: [
            'src/components/IncrementButton.tsx',
            'src/components/DecrementButton.tsx',
            'src/components/ResetButton.tsx',
          ],
        },
      ],
      filesLikelyChanged: [
        { path: 'src/components/IncrementButton.tsx', reason: 'increment', risk: 'low' },
        { path: 'src/components/DecrementButton.tsx', reason: 'decrement', risk: 'low' },
        { path: 'src/components/ResetButton.tsx', reason: 'reset', risk: 'low' },
        { path: 'src/styles.css', reason: 'scoped styles', risk: 'low' },
        { path: 'src/App.tsx', reason: 'wire up', risk: 'medium' },
      ],
      risks: [],
      approvalQuestion: 'ok?',
    }

    const { plan, hasNotFound, rejected } = groundAgentPlan(draft, cat, {
      strict: true,
      task: UI_REBUILD_TASK,
    })

    expect(hasNotFound).toBe(false)
    expect(rejected).toHaveLength(0)
    expect(plan.filesLikelyChanged.some((f) => f.path === 'src/components/IncrementButton.tsx')).toBe(
      true
    )
    expect(plan.filesLikelyChanged.find((f) => f.path === 'src/components/IncrementButton.tsx')?.newFile).toBe(
      true
    )
    expect(plan.filesLikelyChanged.some((f) => f.path === 'src/styles.css' && f.newFile)).toBe(true)
    expect(plan.steps[0]?.files).toContain('src/components/IncrementButton.tsx')
  })

  it('honors explicit newFile: true in planner output', () => {
    const cat = catalog(['src/App.tsx'])
    const check = validateProposedNewFilePath(
      'src/components/IncrementButton.tsx',
      cat,
      UI_REBUILD_TASK
    )
    expect(check.ok).toBe(true)

    const draft: AgentPlan = {
      summary: 'New button',
      steps: [],
      filesLikelyChanged: [
        {
          path: 'src/components/IncrementButton.tsx',
          reason: 'new component',
          risk: 'low',
          newFile: true,
        },
      ],
      risks: [],
      approvalQuestion: 'ok?',
    }
    const { plan, hasNotFound } = groundAgentPlan(draft, cat, { strict: true, task: UI_REBUILD_TASK })
    expect(hasNotFound).toBe(false)
    expect(plan.filesLikelyChanged[0]?.newFile).toBe(true)
  })

  it('still rejects invented Counter.tsx on narrow task without newFile intent', () => {
    const cat = catalog(['src/App.tsx'])
    const draft: AgentPlan = {
      summary: 'Add reset',
      steps: [],
      filesLikelyChanged: [{ path: 'src/Counter.tsx', reason: 'counter', risk: 'low' }],
      risks: [],
      approvalQuestion: 'ok?',
    }
    const { hasNotFound, rejected } = groundAgentPlan(draft, cat, {
      strict: true,
      task: 'add a reset button to the counter',
    })
    expect(hasNotFound).toBe(true)
    expect(rejected.length).toBeGreaterThan(0)
  })
})
