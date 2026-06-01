import { describe, it, expect } from 'vitest'
import {
  buildAgentRunContextBlock,
  buildPlanStepsOutline,
  buildProjectStructureSummary,
  getPlanProgressLabel,
} from '@/lib/agent/agent-run-context'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import type { AgentPlan } from '@/types/agent'
import { createProjectProfile } from '@/lib/projects'

const plan: AgentPlan = {
  summary: 'Update counter button',
  steps: [
    { order: 1, title: 'Read App.tsx', description: 'Inspect component', files: ['src/App.tsx'] },
    { order: 2, title: 'Edit styles', description: 'Change button color', files: ['src/App.css'] },
  ],
  filesLikelyChanged: [{ path: 'src/App.tsx', reason: 'main UI', risk: 'low' }],
  risks: [],
  approvalQuestion: 'Proceed?',
}

describe('agent-run-context', () => {
  it('builds structure summary from catalog', () => {
    const catalog: IndexedPathCatalog = {
      projectId: 'p1',
      entries: [
        { pathId: '1', path: 'src/App.tsx', name: 'App.tsx', extension: '.tsx' },
        { pathId: '2', path: 'src/main.ts', name: 'main.ts', extension: '.ts' },
      ],
      pathSet: new Set(['src/App.tsx', 'src/main.ts']),
      byBasename: new Map(),
      byNormalized: new Map(),
    }
    const summary = buildProjectStructureSummary(catalog)
    expect(summary).toContain('Indexed files: 2')
    expect(summary).toContain('src')
  })

  it('injects project profile and plan into context block', () => {
    const project = createProjectProfile('Demo', {
      projectType: 'Counter App',
      currentGoal: 'Build a counter',
      techStack: 'React',
    })
    const block = buildAgentRunContextBlock({
      project,
      objective: 'Make the button blue',
      plan,
    })
    expect(block).toContain('AGENT RUN CONTEXT')
    expect(block).toContain('PROJECT PROFILE')
    expect(block).toContain('Build a counter')
    expect(block).toContain('Update counter button')
    expect(buildPlanStepsOutline(plan)).toContain('Read App.tsx')
  })

  it('formats plan progress labels by file', () => {
    const label = getPlanProgressLabel(plan, 2, 'edit_file', 'src/App.css')
    expect(label).toContain('Step 2/2')
    expect(label).toContain('Editing')
  })
})
