import { describe, expect, it } from 'vitest'
import type { AgentPlan } from '@/types/agent'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import {
  isHallucinatedNumberedComponentPath,
  validatePlannerFileReferences,
} from '@/lib/agent/plan-file-validator'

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

describe('plan-file-validator', () => {
  it('detects hallucinated ButtonN paths', () => {
    expect(isHallucinatedNumberedComponentPath('src/components/Button0.tsx')).toBe(true)
    expect(isHallucinatedNumberedComponentPath('src/App.tsx')).toBe(false)
  })

  it('calculator plan: blocks unclassified Button0–Button4', () => {
    const map = fileMap(['src/App.tsx', 'src/index.css', 'src/main.tsx'])
    const draft: AgentPlan = {
      summary: 'Build calculator',
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: ['src/App.tsx', 'src/index.css'],
        createNewFiles: [],
      },
      steps: [
        {
          order: 1,
          title: 'Read buttons',
          description: 'inspect',
          files: ['src/components/Button0.tsx'],
        },
      ],
      filesLikelyChanged: [
        { path: 'src/components/Button2.tsx', reason: 'button', risk: 'low' },
      ],
      risks: [],
      approvalQuestion: 'Proceed?',
    }

    const result = validatePlannerFileReferences(draft, map)
    expect(result.valid).toBe(false)
    expect(
      result.blocked.some((b) => b.path.includes('Button0')) ||
        result.unclassified.some((u) => u.path.includes('Button2'))
    ).toBe(true)
  })
})
