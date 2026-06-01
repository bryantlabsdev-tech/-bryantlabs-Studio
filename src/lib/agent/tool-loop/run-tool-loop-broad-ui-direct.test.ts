import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { AgentPlan } from '@/types/agent'
import { runToolLoop } from '@/lib/agent/tool-loop/run-tool-loop'

const CALC_OBJECTIVE =
  'Build a calculator app with keypad — replace placeholder app with production UI'

const plan: AgentPlan = {
  summary: 'Calculator UI',
  approvalQuestion: 'Proceed with calculator UI rebuild?',
  steps: [],
  filesLikelyChanged: [
    { path: 'src/App.tsx', reason: 'main UI', risk: 'low' },
    { path: 'src/index.css', reason: 'styles', risk: 'low' },
  ],
  risks: [],
}

vi.mock('@/lib/agent/broad-ui-direct-generation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agent/broad-ui-direct-generation')>()
  return {
    ...actual,
    runBroadUiDirectFileGeneration: vi.fn(),
  }
})

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/tool-loop/rules', () => ({
  loadProjectRules: vi.fn(async () => ''),
}))

vi.mock('@/lib/agent/tool-loop/mentions', () => ({
  parseAtMentions: () => [],
  resolveAtMentions: vi.fn(async () => []),
  buildMentionsPromptNote: () => '',
}))

vi.mock('@/lib/agent/tool-loop/scope-files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agent/tool-loop/scope-files')>()
  return {
    ...actual,
    resolveScopedEditFiles: vi.fn(async () => ['src/App.tsx', 'src/index.css']),
  }
})

vi.mock('@/lib/assistant-context', () => ({
  buildAssistantSystemPrompt: vi.fn(async () => 'repo'),
}))

vi.mock('@/lib/agent/repo-intelligence', () => ({
  getRepoIntelligence: vi.fn(async () => ({})),
  scheduleRepoIntelligenceRefresh: vi.fn(),
  AgentWorkingMemory: vi.fn().mockImplementation(() => ({
    initPlanFiles: vi.fn(),
    buildPromptBlock: () => '',
    recordRead: vi.fn(),
    recordEdit: vi.fn(),
  })),
}))

vi.mock('@/lib/agent/read-before-edit-hydrate', () => ({
  preloadReadsForEditPaths: vi.fn(async () => ({ ok: true })),
  loadPathContent: vi.fn(),
}))

vi.mock('@/lib/agent/retrieval-context', () => ({
  buildTurnRetrievalBlock: vi.fn(async () => ''),
}))

import { runBroadUiDirectFileGeneration } from '@/lib/agent/broad-ui-direct-generation'
import { completeChatForAgent } from '@/lib/agent/agent-ai'

describe('runToolLoop broad UI direct generation first', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(runBroadUiDirectFileGeneration).mockResolvedValue({
      ok: true,
      patches: [],
      appliedPaths: ['src/App.tsx', 'src/index.css'],
      steps: 2,
      fileLogs: [],
      attemptLogs: [],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
    })
  })

  it('runs direct file generation before tool JSON chat', async () => {
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runToolLoop({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      plan,
      approvalMode: 'auto_safe',
      callbacks: {
        onStream: vi.fn(),
        onToolStep: vi.fn(),
        shouldContinue: () => true,
      },
    })

    expect(runBroadUiDirectFileGeneration).toHaveBeenCalledTimes(1)
    expect(completeChatForAgent).not.toHaveBeenCalled()
    expect(result.broadUiDirectGeneration).toBe(true)
    expect(result.appliedPaths).toContain('src/App.tsx')
  })

  it('returns partialApplied with patches when only App.tsx applied', async () => {
    vi.mocked(runBroadUiDirectFileGeneration).mockResolvedValue({
      ok: false,
      partialApplied: true,
      partialAppliedReason: 'partial',
      patches: [{ id: 'p1', path: 'src/App.tsx' } as never],
      appliedPaths: ['src/App.tsx'],
      steps: 1,
      fileLogs: [],
      attemptLogs: [],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
    })

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runToolLoop({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      plan,
      approvalMode: 'auto_safe',
      callbacks: {
        onStream: vi.fn(),
        onToolStep: vi.fn(),
        shouldContinue: () => true,
      },
    })

    expect(result.partialApplied).toBe(true)
    expect(result.patches).toHaveLength(1)
    expect(result.failedNoFullContent).toBeUndefined()
    expect(completeChatForAgent).not.toHaveBeenCalled()
  })

  it('returns failedNoFullContent without calling tool JSON when direct gen fails', async () => {
    vi.mocked(runBroadUiDirectFileGeneration).mockResolvedValue({
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 2,
      fileLogs: [],
      attemptLogs: [],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
      failureReason: 'Model did not generate required file content for broad UI rebuild',
    })

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runToolLoop({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      plan,
      approvalMode: 'auto_safe',
      callbacks: {
        onStream: vi.fn(),
        onToolStep: vi.fn(),
        shouldContinue: () => true,
      },
    })

    expect(result.failedNoFullContent).toBe(true)
    expect(result.appliedPaths).toHaveLength(0)
    expect(completeChatForAgent).not.toHaveBeenCalled()
  })
})
