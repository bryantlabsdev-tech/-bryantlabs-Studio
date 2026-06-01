import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { resolveDeterministicToolPlan } from '@/lib/agent/tool-loop/deterministic-tool-plan'
import {
  ensureReadSatisfiedForEdit,
  editPathsFromToolSteps,
  preloadReadsForEditPaths,
} from '@/lib/agent/read-before-edit-hydrate'

vi.mock('@/lib/ide/files', () => ({
  readProjectFile: vi.fn(),
}))

vi.mock('@/lib/agent/patch', () => ({
  loadFileContentFromIndex: vi.fn(),
}))

vi.mock('@/lib/agent/surgical-patch', () => ({
  buildPatchFromRawSurgical: vi.fn(),
}))

vi.mock('@/lib/agent/surgical-patch-build', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/agent/surgical-patch-build')>()
  const { buildPatchFromRawSurgical } = await import('@/lib/agent/surgical-patch')
  return {
    ...actual,
    buildPatchWithFallbacks: vi.fn(async (raw, before, options) => {
      const patch = await buildPatchFromRawSurgical(
        { ...raw, file: raw.file ?? raw.path ?? 'src/App.tsx' },
        before,
        {
          summary: options.summary ?? 'test',
          uncertain: false,
          projectId: options.projectId,
          allowFullRewriteFallback: true,
        }
      )
      return {
        patch,
        strategy: 'full_file' as const,
        isRunCreatedFile: false,
        hasFullContent: Boolean(raw.fullContent),
        fallbackUsed: 'none' as const,
      }
    }),
  }
})

vi.mock('@/lib/agent/apply', () => ({
  applyPatchesToRepo: vi.fn(),
  PatchPersistenceError: class PatchPersistenceError extends Error {},
}))

vi.mock('@/lib/agent/repo-intelligence', () => ({
  gatherSemanticEditContext: vi.fn().mockResolvedValue({
    why: 'test',
    promptBlock: '',
  }),
  getRepoIntelligence: vi.fn().mockResolvedValue(null),
  planSurgicalEdit: vi.fn().mockReturnValue({
    why: 'test',
    regionLabel: 'component',
  }),
  touchFileIntel: vi.fn(),
  incrementalReindexFiles: vi.fn(),
  normalizeImportsPostEdit: (c: string) => c,
}))

vi.mock('@/lib/agent/patch-validate', () => ({
  validatePatchDetailed: vi.fn().mockReturnValue([]),
  validatePatchBatch: vi.fn((patches: unknown[]) => ({
    valid: patches,
    rejected: [],
  })),
  resolvePatchValidationMode: vi.fn().mockReturnValue({ mode: 'regeneration', reasons: [] }),
}))

import { readProjectFile } from '@/lib/ide/files'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import type { ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'

const STARTER_APP = `export default function App() {
  return <div className="starter">old</div>
}`

describe('read-before-edit hydration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadFileContentFromIndex).mockResolvedValue(STARTER_APP)
    vi.mocked(readProjectFile).mockResolvedValue({
      ok: true,
      content: STARTER_APP,
    })
  })

  it('auto-reads when working memory has no prior read_file', async () => {
    const mem = new AgentWorkingMemory({ objective: 'test' })
    const logs: string[] = []

    const result = await ensureReadSatisfiedForEdit({
      projectId: 'p1',
      path: 'src/App.tsx',
      workingMemory: mem,
      log: (m) => logs.push(m),
    })

    expect(result.ok).toBe(true)
    expect(mem.hasReadFile('src/App.tsx')).toBe(true)
    expect(logs.some((l) => l.includes('Auto-reading App.tsx'))).toBe(true)
    expect(logs.some((l) => l.includes('Read satisfied for edit_file'))).toBe(true)
  })

  it('preloads deterministic calculator template edit paths when emergency fallback is on', async () => {
    const objective = 'Build a calculator with a real keypad'
    const plan = resolveDeterministicToolPlan(objective, {
      ...DEFAULT_SETTINGS,
      useEmergencyTemplateFallback: true,
    })
    expect(plan?.templateId).toBe('calculator')

    const paths = editPathsFromToolSteps(plan!.steps)
    expect(paths).toContain('src/App.tsx')
    expect(paths).toContain('src/index.css')

    const mem = new AgentWorkingMemory({ objective })
    const pre = await preloadReadsForEditPaths({
      projectId: 'p1',
      paths,
      workingMemory: mem,
    })
    expect(pre.ok).toBe(true)
    expect(mem.hasReadFile('src/App.tsx')).toBe(true)
    expect(mem.hasReadFile('src/index.css')).toBe(true)
  })
})

describe('executeAgentTool edit_file with auto-read (calculator template)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadFileContentFromIndex).mockResolvedValue(STARTER_APP)
    vi.mocked(readProjectFile).mockResolvedValue({
      ok: true,
      content: STARTER_APP,
    })
    vi.mocked(applyPatchesToRepo).mockResolvedValue({
      batchId: 'batch-1',
      changedPaths: ['src/App.tsx'],
    })
    vi.mocked(buildPatchFromRawSurgical).mockResolvedValue({
      id: 'patch-1',
      path: 'src/App.tsx',
      content: buildCalculatorAppTsx(),
      summary: 'calculator template',
      diffLines: [],
      confidence: { score: 90, reasons: ['test'] },
      kind: 'full_file',
      action: 'update',
      reason: 'test',
      uncertain: false,
      beforeContent: STARTER_APP,
    } as unknown as AgentPatch)
  })

  it('produces and applies patch when read_file was never called', async () => {
    const objective = 'Build a calculator with keypad buttons 0-9'
    const mem = new AgentWorkingMemory({ objective })
    const editPolicy = resolveEditPolicy({ objective })
    expect(editPolicy.kind).toBe('broad_rebuild')

    const logs: string[] = []
    const result = await executeAgentTool({
      tool: 'edit_file',
      args: {
        path: 'src/App.tsx',
        fullContent: buildCalculatorAppTsx(),
        allowFullRewrite: true,
        summary: 'calculator template',
      },
      project: { id: 'p1', name: 'Test', createdAt: 0, updatedAt: 0 } as ProjectProfile,
      sessionId: 's1',
      approvalMode: 'auto_safe',
      autoApplyEdits: true,
      workingMemory: mem,
      objective,
      editPolicy,
      onHydrationLog: (m) => logs.push(m),
    })

    expect(logs.some((l) => l.includes('Auto-reading App.tsx'))).toBe(true)
    expect(result.output).not.toContain("Cannot access 'fileEditPolicy' before initialization")
    expect(result.ok).toBe(true)
    expect(result.patch?.path).toBe('src/App.tsx')
    expect(result.applied).toBe(true)
    expect(applyPatchesToRepo).toHaveBeenCalled()
  })

  it('broad UI direct fullContent apply does not hit fileEditPolicy TDZ', async () => {
    const objective =
      'Build a calculator app with keypad — replace placeholder app with production UI'
    const mem = new AgentWorkingMemory({ objective })
    const editPolicy = resolveEditPolicy({ objective })

    const result = await executeAgentTool({
      tool: 'edit_file',
      args: {
        path: 'src/App.tsx',
        fullContent: buildCalculatorAppTsx(),
        allowFullRewrite: true,
        summary: 'Broad UI direct file generation',
        broadUiDirectGeneration: true,
      },
      project: { id: 'p1', name: 'Test', createdAt: 0, updatedAt: 0 } as ProjectProfile,
      sessionId: 's1',
      approvalMode: 'auto_safe',
      autoApplyEdits: true,
      workingMemory: mem,
      objective,
      editPolicy,
    })

    expect(result.output).not.toContain("Cannot access 'fileEditPolicy' before initialization")
    if (!result.ok) {
      expect(
        result.output,
        `edit_file should succeed after policy init; got: ${result.output.slice(0, 500)}`
      ).not.toMatch(/fileEditPolicy.*before initialization/)
    }
  })
})
