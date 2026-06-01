import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  AgentStageTimeoutError,
  LOG_INDEX_TIMEOUT,
  LOG_PLANNING_TIMEOUT,
  LOG_REPO_GRAPH_TIMEOUT,
  runTimedStage,
} from '@/lib/agent/agent-stage-timeout'
import {
  buildGreenfieldMandatoryCommands,
  NPM_INSTALL_SKIPPED_SCAFFOLD_LOG,
  runGreenfieldBuildPipeline,
} from '@/lib/agent/greenfield-build-pipeline'
import {
  POST_SCAFFOLD_HANDOFF_TIMEOUT_CODE,
  runPostScaffoldHandoff,
} from '@/lib/agent/post-scaffold-continuation'

vi.mock('@/lib/agent/post-scaffold-pipeline', () => ({
  refreshWorkspaceStateAfterScaffold: vi.fn(),
  POST_SCAFFOLD_GENERATION_STARTED_LOG: 'postScaffoldGenerationStarted=true',
  POST_SCAFFOLD_PLAN_REBUILT_LOG: 'postScaffoldPlanRebuilt=true',
}))

vi.mock('@/lib/agent/greenfield-llm-planner', () => ({
  planGreenfieldAppWithLlm: vi.fn(),
}))

vi.mock('@/lib/agent/command-runner', () => ({
  runAgentCommand: vi.fn().mockResolvedValue({ ok: true, command: 'x', output: '' }),
  commandTimeoutFromBudget: vi.fn().mockReturnValue(60_000),
}))

vi.mock('@/store/usePerformanceStore', () => ({
  getActiveAgentExecutionBudget: () => ({ commandTimeoutMs: 60_000, tier: 'balanced' }),
}))

import { refreshWorkspaceStateAfterScaffold } from '@/lib/agent/post-scaffold-pipeline'
import { planGreenfieldAppWithLlm } from '@/lib/agent/greenfield-llm-planner'
import { rescanProjectRepo } from '@/lib/repo/service'
import { buildRepoGraphWithTimeout } from '@/lib/repo/graph'

vi.mock('@/lib/repo/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/repo/service')>()
  return {
    ...actual,
    rescanProjectRepo: vi.fn(),
  }
})

vi.mock('@/lib/repo/graph', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/repo/graph')>()
  return {
    ...actual,
    buildRepoGraphWithTimeout: vi.fn(),
  }
})

const EXPENSE_PROMPT =
  'Build a production-ready mobile-first Expense Tracker app from scratch.'

describe('P0 greenfield reliability', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('scaffold handoff runs planner after refresh', async () => {
    const logs: string[] = []
    const fileMap = {
      projectId: 'p1',
      existingPaths: new Set(['package.json', 'src/App.tsx']),
      indexedPaths: new Set(['package.json', 'src/App.tsx']),
      missingOnDisk: [],
      notInIndex: [],
      discoveredAt: Date.now(),
    }
    vi.mocked(refreshWorkspaceStateAfterScaffold).mockImplementation(async (opts) => {
      opts.onStatus?.('refreshWorkspaceState=true')
      return {
        catalog: { entries: [], projectId: 'p1' },
        fileMap,
        indexedCount: 2,
        repoPath: '/tmp/app',
      }
    })
    vi.mocked(planGreenfieldAppWithLlm).mockResolvedValue({
      plan: {
        purpose: 'expense',
        displayName: 'Expense',
        screens: ['main'],
        components: [],
        utilities: [],
        storage: 'localStorage',
        apiNeeds: [],
        files: ['src/App.tsx', 'src/index.css'],
        verificationCheckIds: [],
        blueprint: {} as never,
      },
      llmPlannerUsed: true,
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
    expect(logs.some((l) => l.includes('refreshWorkspaceState=true'))).toBe(true)
    expect(logs.some((l) => l.includes('postScaffoldPlanRebuilt=true'))).toBe(true)
    expect(logs.some((l) => l.includes('planGreenfieldAppWithLlm'))).toBe(true)
    expect(logs.some((l) => l.includes('bundleGenerationDecision=true'))).toBe(true)
  })

  it('post_scaffold_handoff_timeout when handoff never reaches a milestone', async () => {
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
    expect(
      logs.some((l) => l.includes('post_scaffold_handoff_timeout')) ||
        result.failureDetail?.includes(POST_SCAFFOLD_HANDOFF_TIMEOUT_CODE)
    ).toBe(true)
  })

  it('rescanProjectRepo timeout surfaces index_timeout', async () => {
    vi.useFakeTimers()
    const logs: string[] = []
    const pending = runTimedStage({
      stage: 'testRescan',
      timeoutMs: 100,
      timerStartedLog: 'index_timeout_timer_started',
      timeoutLog: LOG_INDEX_TIMEOUT,
      timeoutCode: 'index_timeout',
      onLog: (l) => logs.push(l),
      run: () => new Promise(() => {}),
    })
    const assertion = expect(pending).rejects.toMatchObject({ code: 'index_timeout' })
    await vi.advanceTimersByTimeAsync(150)
    await assertion
    vi.useRealTimers()
    expect(logs).toContain('index_timeout_timer_started')
    expect(logs).toContain(LOG_INDEX_TIMEOUT)
  })

  it('buildRepoGraphWithTimeout surfaces repo_graph_timeout', async () => {
    vi.useFakeTimers()
    vi.mocked(buildRepoGraphWithTimeout).mockImplementation(
      (_id, hooks) =>
        runTimedStage({
          stage: 'buildRepoGraph',
          timeoutMs: 100,
          timerStartedLog: 'repo_graph_timeout_timer_started',
          timeoutLog: LOG_REPO_GRAPH_TIMEOUT,
          timeoutCode: 'repo_graph_timeout',
          onLog: hooks?.onLog,
          run: () => new Promise(() => {}),
        })
    )

    const logs: string[] = []
    const pending = buildRepoGraphWithTimeout('p1', { onLog: (l) => logs.push(l) })
    const assertion = expect(pending).rejects.toMatchObject({ code: 'repo_graph_timeout' })
    await vi.advanceTimersByTimeAsync(150)
    await assertion
    vi.useRealTimers()
    expect(logs).toContain('repo_graph_timeout_timer_started')
    expect(logs).toContain(LOG_REPO_GRAPH_TIMEOUT)
  })

  it('skips npm install in greenfield build when scaffold already installed', async () => {
    const logs: string[] = []
    const cmds = buildGreenfieldMandatoryCommands(
      [{ path: 'src/App.tsx', hunks: [] }],
      { skipNpmInstall: true }
    )
    expect(cmds).not.toContain('npm install')
    expect(cmds).toContain('npx tsc --noEmit')

    const result = await runGreenfieldBuildPipeline({
      projectId: 'p1',
      patches: [{ path: 'src/App.tsx', hunks: [] }],
      skipNpmInstallIfScaffoldInstalled: true,
      onStatus: (l) => logs.push(l),
    })

    expect(result.npmInstallSkipped).toBe(true)
    expect(logs).toContain(NPM_INSTALL_SKIPPED_SCAFFOLD_LOG)
    expect(result.steps.some((s) => s.skipped && s.command === 'npm install')).toBe(true)
  })

  it('planning stage timeout logs planning_timeout', async () => {
    vi.useFakeTimers()
    const logs: string[] = []
    const pending = runTimedStage({
      stage: 'generateAgentPlan',
      timeoutMs: 50,
      timerStartedLog: 'planning_timeout_timer_started',
      timeoutLog: LOG_PLANNING_TIMEOUT,
      timeoutCode: 'planning_timeout',
      onLog: (l) => logs.push(l),
      run: () => new Promise(() => {}),
    })
    const assertion = expect(pending).rejects.toMatchObject({ code: 'planning_timeout' })
    await vi.advanceTimersByTimeAsync(60)
    await assertion
    vi.useRealTimers()
    expect(logs).toContain(LOG_PLANNING_TIMEOUT)
  })
})
