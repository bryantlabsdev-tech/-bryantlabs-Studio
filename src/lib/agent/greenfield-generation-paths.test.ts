import { describe, expect, it } from 'vitest'
import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import { planGreenfieldAppHeuristic } from '@/lib/agent/greenfield-planner'
import {
  applyGreenfieldPlanFileExpansion,
  getHeuristicBlueprintPaths,
  resolveGreenfieldGenerationFilePaths,
} from '@/lib/agent/greenfield-generation-paths'

const EXPENSE_OBJECTIVE =
  'Build a production-ready Expense Tracker app with dashboard, add/edit/delete expenses, categories, CSV export, and localStorage.'

describe('greenfield-generation-paths', () => {
  it('expands collapsed LLM plan back to heuristic file count', () => {
    const heuristic = planGreenfieldAppHeuristic(EXPENSE_OBJECTIVE)
    expect(heuristic.files.length).toBeGreaterThan(3)

    const collapsed = {
      ...heuristic,
      files: ['src/App.tsx', 'src/index.css'],
      blueprint: {
        ...heuristic.blueprint,
        allPaths: ['src/App.tsx', 'src/index.css'],
        files: heuristic.blueprint.files.slice(0, 2),
      },
    }

    const expanded = applyGreenfieldPlanFileExpansion(collapsed, EXPENSE_OBJECTIVE)
    expect(expanded.files.length).toBeGreaterThan(3)
    expect(expanded.files).toContain('src/components/EntryForm.tsx')
  })

  it('resolveGreenfieldGenerationFilePaths unions agent and greenfield paths', () => {
    const plan = planGreenfieldAppHeuristic(EXPENSE_OBJECTIVE)
    const paths = resolveGreenfieldGenerationFilePaths({
      greenfieldPlan: {
        ...plan,
        files: ['src/App.tsx', 'src/index.css'],
      },
      productBlueprintPaths: ['src/App.tsx'],
      objective: EXPENSE_OBJECTIVE,
    })
    expect(paths.length).toBeGreaterThan(3)
  })

  it('getHeuristicBlueprintPaths re-infers when blueprint paths were collapsed', () => {
    const heuristic = inferDynamicAppBlueprint(EXPENSE_OBJECTIVE)
    const paths = getHeuristicBlueprintPaths(
      {
        purpose: heuristic.purpose,
        displayName: heuristic.displayName,
        screens: heuristic.screens,
        components: [],
        utilities: [],
        storage: heuristic.storage,
        apiNeeds: [],
        files: ['src/App.tsx', 'src/index.css'],
        verificationCheckIds: [],
        blueprint: {
          ...heuristic,
          allPaths: ['src/App.tsx', 'src/index.css'],
          files: heuristic.files.slice(0, 2),
        },
      },
      EXPENSE_OBJECTIVE
    )
    expect(paths.length).toBeGreaterThan(3)
  })
})
