import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'

vi.mock('@/lib/agent/post-scaffold-pipeline', () => ({
  refreshWorkspaceStateAfterScaffold: vi.fn(),
  POST_SCAFFOLD_GENERATION_STARTED_LOG: 'postScaffoldGenerationStarted=true',
  POST_SCAFFOLD_PLAN_REBUILT_LOG: 'postScaffoldPlanRebuilt=true',
}))

vi.mock('@/lib/agent/greenfield-llm-planner', () => ({
  planGreenfieldAppWithLlm: vi.fn(),
}))

import { refreshWorkspaceStateAfterScaffold } from '@/lib/agent/post-scaffold-pipeline'
import { planGreenfieldAppWithLlm } from '@/lib/agent/greenfield-llm-planner'
import { planGreenfieldAppHeuristic } from '@/lib/agent/greenfield-planner'
import {
  REFRESH_WORKSPACE_LOG,
  runPostScaffoldHandoff,
  formatScaffoldContinuationFailureDetail,
} from '@/lib/agent/post-scaffold-continuation'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

const EXPENSE_PROMPT =
  'Build a production-ready mobile-first Expense Tracker app from scratch.'

function viteMap(): ProjectFileMap {
  const paths = new Set([
    'package.json',
    'vite.config.ts',
    'src/main.tsx',
    'src/App.tsx',
    'src/index.css',
  ])
  return {
    projectId: 'p1',
    existingPaths: paths,
    indexedPaths: paths,
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

describe('runPostScaffoldHandoff', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('refreshes workspace before LLM planner and emits expected logs', async () => {
    const logs: string[] = []
    const fileMap = viteMap()
    vi.mocked(refreshWorkspaceStateAfterScaffold).mockResolvedValue({
      catalog: { entries: [], projectId: 'p1' },
      fileMap,
      indexedCount: 10,
      repoPath: '/tmp/expense-app',
    })
    vi.mocked(planGreenfieldAppWithLlm).mockResolvedValue({
      plan: planGreenfieldAppHeuristic(EXPENSE_PROMPT, { existingPaths: fileMap.existingPaths }),
      llmPlannerUsed: true,
    })

    const order: string[] = []
    vi.mocked(refreshWorkspaceStateAfterScaffold).mockImplementation(async (opts) => {
      order.push('refresh')
      opts.onStatus?.('refreshWorkspaceState=true')
      return {
        catalog: { entries: [], projectId: 'p1' },
        fileMap,
        indexedCount: 10,
        repoPath: '/tmp/expense-app',
      }
    })
    vi.mocked(planGreenfieldAppWithLlm).mockImplementation(async () => {
      order.push('llm')
      return {
        plan: planGreenfieldAppHeuristic(EXPENSE_PROMPT, { existingPaths: fileMap.existingPaths }),
        llmPlannerUsed: true,
      }
    })

    const result = await runPostScaffoldHandoff({
      projectId: 'p1',
      objective: EXPENSE_PROMPT,
      settings: DEFAULT_SETTINGS,
      scaffoldMeta: {
        scaffoldCreated: true,
        npmInstallComplete: true,
        indexRescanned: true,
      },
      skipRescan: true,
      onStatus: (m) => logs.push(m),
    })

    expect(result.ok).toBe(true)
    expect(order).toEqual(['refresh', 'llm'])
    expect(logs.some((l) => l.includes('postScaffoldContinuationStarted=true'))).toBe(true)
    expect(logs.some((l) => l.includes(REFRESH_WORKSPACE_LOG))).toBe(true)
    expect(logs.some((l) => l.includes('After scaffold: 5 file(s)'))).toBe(true)
    expect(logs.some((l) => l.includes('postScaffoldPlanRebuilt=true'))).toBe(true)
    expect(logs.some((l) => l.includes('postScaffoldGenerationStarted=true'))).toBe(true)
    expect(refreshWorkspaceStateAfterScaffold).toHaveBeenCalledWith(
      expect.objectContaining({ skipRescan: true })
    )
  })

  it('fails with scaffold_continuation_failed when refresh times out', async () => {
    vi.useFakeTimers()
    const logs: string[] = []
    vi.mocked(refreshWorkspaceStateAfterScaffold).mockImplementation(
      () => new Promise(() => {})
    )

    const pending = runPostScaffoldHandoff({
      projectId: 'p1',
      objective: EXPENSE_PROMPT,
      settings: DEFAULT_SETTINGS,
      scaffoldMeta: {
        scaffoldCreated: true,
        npmInstallComplete: true,
        indexRescanned: true,
      },
      onStatus: (m) => logs.push(m),
    })
    await vi.advanceTimersByTimeAsync(5_000)
    const result = await pending
    vi.useRealTimers()

    expect(result.ok).toBe(false)
    expect(result.failureDetail).toContain('scaffold_continuation_failed')
    expect(logs.some((l) => l.includes('scaffoldContinuationFailed=true'))).toBe(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats failure detail with disk metadata', () => {
    const line = formatScaffoldContinuationFailureDetail({
      scaffoldCreated: true,
      npmInstallComplete: true,
      indexRescanned: true,
      cwd: '/projects/expense',
      fileCountOnDisk: 10,
      packageJsonExists: true,
      reason: 'refresh_workspace_timeout',
    })
    expect(line).toContain('packageJsonExists=true')
    expect(line).toContain('fileCountOnDisk=10')
  })
})
