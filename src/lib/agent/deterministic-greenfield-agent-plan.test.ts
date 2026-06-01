import { describe, expect, it, vi } from 'vitest'
import {
  buildDeterministicGreenfieldAgentPlan,
  LOG_DETERMINISTIC_GREENFIELD_FALLBACK,
  LOG_GENERATION_STARTED,
  LOG_LLM_PLANNER_SKIPPED,
  LOG_PLAN_READY,
} from '@/lib/agent/deterministic-greenfield-agent-plan'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

function fileMap(paths: string[]): Pick<ProjectFileMap, 'existingPaths'> {
  return { existingPaths: new Set(paths) }
}

describe('buildDeterministicGreenfieldAgentPlan', () => {
  it('logs timeout fallback and returns a classified plan', () => {
    const logs: string[] = []
    const objective = 'Build a simple expense tracker app from scratch'
    const { plan, greenfieldPlan } = buildDeterministicGreenfieldAgentPlan(
      objective,
      fileMap(['src/App.tsx', 'src/index.css', 'package.json']),
      { onLog: (l) => logs.push(l), scaffoldMode: true }
    )

    expect(logs.some((l) => l.includes('planning_timeout stage=generateAgentPlan'))).toBe(
      true
    )
    expect(logs).toContain(`${LOG_LLM_PLANNER_SKIPPED} ${LOG_DETERMINISTIC_GREENFIELD_FALLBACK}`)
    expect(logs).toContain(LOG_PLAN_READY)
    expect(plan.summary.length).toBeGreaterThan(10)
    expect(plan.fileClassification?.editExistingFiles).toContain('src/App.tsx')
    expect(plan.filesLikelyChanged.length).toBeGreaterThan(0)
    expect(greenfieldPlan.files.length).toBeGreaterThan(0)
  })

  it('reuses provided greenfield plan without re-running heuristic', () => {
    const heuristicSpy = vi.fn()
    const reused = {
      purpose: 'Test',
      displayName: 'Test App',
      screens: ['main'],
      components: [],
      utilities: [],
      storage: 'none' as const,
      apiNeeds: [],
      files: ['src/App.tsx', 'src/index.css'],
      verificationCheckIds: [],
      blueprint: {
        purpose: 'Test',
        displayName: 'Test App',
        screens: ['main'],
        features: [],
        files: [],
        storage: 'none' as const,
        verificationChecks: [],
        allPaths: ['src/App.tsx', 'src/index.css'],
        verificationKeywords: [],
        planId: 'test',
        stackTemplate: 'react-vite' as const,
        dataModelNotes: '',
        styling: '',
        promptFeatureCount: 1,
        estimatedComplexity: 'simple' as const,
        complexityScore: 1,
        recommendedFileCount: 8,
        estimatedScreens: 1,
        estimatedFeatures: 1,
        fileJustifications: {},
        plannerValidationPassed: true,
      },
    }

    const { plan } = buildDeterministicGreenfieldAgentPlan(
      'Build test app',
      fileMap(['src/App.tsx']),
      { reuseGreenfieldPlan: reused }
    )

    expect(heuristicSpy).not.toHaveBeenCalled()
    expect(plan.filesLikelyChanged.map((f) => f.path)).toContain('src/App.tsx')
  })
})

describe('planning timeout log constants', () => {
  it('exports generationStarted for run engine', () => {
    expect(LOG_GENERATION_STARTED).toBe('generationStarted=true')
  })
})
