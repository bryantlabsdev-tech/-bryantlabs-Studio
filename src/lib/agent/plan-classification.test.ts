import { describe, expect, it } from 'vitest'
import type { AgentPlan } from '@/types/agent'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import {
  normalizePlanWithClassification,
  validatePlannerFileReferences,
} from '@/lib/agent/plan-classification'

function fileMap(paths: string[]): ProjectFileMap {
  const existingPaths = new Set(paths)
  return {
    projectId: 'p1',
    existingPaths,
    indexedPaths: existingPaths,
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

function catalog(paths: string[]): IndexedPathCatalog {
  return {
    projectId: 'p1',
    entries: paths.map((path) => ({
      pathId: path,
      path,
      name: path.split('/').pop() ?? path,
      extension: path.split('.').pop() ?? '',
    })),
    pathSet: new Set(paths),
    byBasename: new Map(paths.map((p) => [p.split('/').pop()!, [p]])),
    byNormalized: new Map(paths.map((p) => [p, p])),
  }
}

describe('plan-classification', () => {
  it('calculator with separate components: edit existing + create new', () => {
    const map = fileMap(['src/App.tsx', 'src/index.css', 'src/main.tsx'])
    const cat = catalog(['src/App.tsx', 'src/index.css', 'src/main.tsx'])

    const draft: AgentPlan = {
      summary: 'Calculator with button components',
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: ['src/App.tsx', 'src/index.css'],
        createNewFiles: [
          'src/components/NumberButton.tsx',
          'src/components/OperationButton.tsx',
          'src/components/ClearButton.tsx',
        ],
      },
      steps: [],
      filesLikelyChanged: [
        { path: 'src/App.tsx', reason: 'wire calculator', risk: 'medium' },
        { path: 'src/index.css', reason: 'styles', risk: 'low' },
        {
          path: 'src/components/NumberButton.tsx',
          reason: 'digit buttons',
          risk: 'low',
          newFile: true,
        },
        {
          path: 'src/components/OperationButton.tsx',
          reason: 'ops',
          risk: 'low',
          newFile: true,
        },
        {
          path: 'src/components/ClearButton.tsx',
          reason: 'clear',
          risk: 'low',
          newFile: true,
        },
      ],
      risks: [],
      approvalQuestion: 'Proceed?',
    }

    const plan = normalizePlanWithClassification(draft)
    const result = validatePlannerFileReferences(
      plan,
      map,
      cat,
      'Build calculator with separate button components'
    )

    expect(result.valid).toBe(true)
    expect(result.needsReplan).toBe(false)
    expect(result.createNew).toEqual(
      expect.arrayContaining([
        'src/components/NumberButton.tsx',
        'src/components/OperationButton.tsx',
        'src/components/ClearButton.tsx',
      ])
    )
    expect(result.editExisting).toEqual(
      expect.arrayContaining(['src/App.tsx', 'src/index.css'])
    )
    expect(result.blocked).toHaveLength(0)
  })

  it('blocks hallucinated ButtonN in edit_existing_files', () => {
    const map = fileMap(['src/App.tsx'])
    const draft: AgentPlan = {
      summary: 'bad',
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: ['src/components/Button0.tsx'],
        createNewFiles: [],
      },
      steps: [],
      filesLikelyChanged: [],
      risks: [],
      approvalQuestion: '?',
    }
    const result = validatePlannerFileReferences(draft, map)
    expect(result.valid).toBe(false)
    expect(result.blocked.some((b) => b.path.includes('Button0'))).toBe(true)
  })

  it('needs replan when missing path is unclassified', () => {
    const map = fileMap(['src/App.tsx'])
    const draft: AgentPlan = {
      summary: 'unclassified',
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: ['src/App.tsx'],
        createNewFiles: [],
      },
      steps: [{ order: 1, title: 'x', description: '', files: ['src/components/Extra.tsx'] }],
      filesLikelyChanged: [],
      risks: [],
      approvalQuestion: '?',
    }
    const result = validatePlannerFileReferences(draft, map)
    expect(result.needsReplan).toBe(true)
    expect(result.unclassified.some((u) => u.path === 'src/components/Extra.tsx')).toBe(
      true
    )
  })
})
