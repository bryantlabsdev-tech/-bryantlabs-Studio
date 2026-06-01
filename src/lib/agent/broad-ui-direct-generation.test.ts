import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { validateEditFileForm } from '@/lib/agent/tool-loop/edit-file-args'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'
import {
  buildDirectFileUserPrompt,
  buildShortDirectFileUserPrompt,
  broadUiDirectPathsSatisfied,
  formatBroadUiPreApplyPolicyLog,
  formatDirectGenApplyLog,
  formatCalculatorGenDiagnostic,
  formatDirectGenAttemptLine,
  normalizeDirectFileRaw,
  requiredBroadUiDirectPaths,
  runBroadUiDirectFileGeneration,
  shouldUseBroadUiDirectGenerationFirst,
  validateRawFileContent,
} from '@/lib/agent/broad-ui-direct-generation'
import { shouldSkipBuildForBroadUiNoEdits } from '@/lib/agent/broad-ui-full-content-recovery'

const APP_PATH = 'src/App.tsx'
const CSS_PATH = 'src/index.css'
const CALC_OBJECTIVE =
  'Build a calculator app with keypad — replace placeholder app with production UI'

const VALID_APP = `import { useEffect, useState } from 'react'
import './index.css'

export default function App() {
  const [display, setDisplay] = useState('0')
  const del = () => setDisplay((d) => d.slice(0, -1) || '0')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') del()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="calc-shell">
      <div className="calc-display" aria-live="polite">{display}</div>
      <div className="calc-grid">
        <button type="button" className="calc-btn" onClick={() => setDisplay('1')}>1</button>
        <button type="button" className="calc-btn" onClick={del} aria-label="Delete">⌫</button>
      </div>
    </div>
  )
}
`

const VALID_CSS = `.calc-root {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100vh;
}
.calc-shell {
  width: min(100%, 360px);
  padding: 1rem;
}
.calc-display {
  font-size: 2rem;
  margin-bottom: 0.75rem;
}
.calc-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
}
.calc-btn {
  min-height: 48px;
  padding: 0.75rem;
}
@media (max-width: 380px) {
  .calc-btn {
    min-height: 44px;
  }
}
`

const INVALID_APP = `export default function App() {
  return (
    <div>Add calculator UI components here</div>
  )
}
`

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/tool-loop/execute-tool', () => ({
  executeAgentTool: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'

function mockApplySuccess() {
  vi.mocked(executeAgentTool).mockImplementation(async (opts) => {
    const path = String(opts.args?.path ?? '')
    return {
      ok: true,
      output: 'applied',
      patch: {
        id: `p-${path}`,
        path,
        content: 'x',
        summary: 'direct',
        diffLines: [],
        confidence: { score: 90, reasons: ['test'] },
        kind: 'full_file',
        action: 'update',
        reason: 'direct',
        uncertain: false,
      } as unknown as AgentPatch,
      applied: true,
    }
  })
}

describe('formatBroadUiPreApplyPolicyLog', () => {
  it('includes policy fields for diagnostics', () => {
    const resolution = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      isTargetedRepair: false,
    })
    const line = formatBroadUiPreApplyPolicyLog(APP_PATH, resolution)
    expect(line).toContain('pre_apply')
    expect(line).toContain('selectedPolicy=')
    expect(line).toContain('broadUiRebuild=')
    expect(line).toContain('isTargetedRepair=false')
  })
})

describe('shouldUseBroadUiDirectGenerationFirst', () => {
  it('is true for broad_rebuild calculator tasks', () => {
    const policy = resolveEditPolicy({ objective: CALC_OBJECTIVE })
    expect(policy.kind).toBe('broad_rebuild')
    expect(shouldUseBroadUiDirectGenerationFirst({ editPolicy: policy })).toBe(true)
  })
})

describe('buildShortDirectFileUserPrompt', () => {
  it('uses short calculator prompts', () => {
    expect(buildShortDirectFileUserPrompt(APP_PATH)).toContain('calculator')
    expect(buildShortDirectFileUserPrompt(CSS_PATH)).toContain('CSS')
  })
})

describe('runBroadUiDirectFileGeneration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApplySuccess()
  })

  it('applies valid App.tsx and logs provider details', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce(VALID_APP)
      .mockResolvedValueOnce(VALID_CSS)

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(result.ok).toBe(true)
    expect(result.patches).toHaveLength(2)
    expect(result.appliedPaths).toEqual([APP_PATH, CSS_PATH])
    expect(diagnostics.some((d) => d.includes(`validation file=${APP_PATH}`) && d.includes('passed=true'))).toBe(
      true
    )
    expect(diagnostics.some((d) => d.includes(formatDirectGenApplyLog(APP_PATH, true)))).toBe(true)
    expect(diagnostics.some((d) => d.includes(`pre_apply path=${APP_PATH}`))).toBe(true)
    expect(diagnostics.some((d) => d.includes(`start file=${APP_PATH}`))).toBe(true)
  })

  it('returns structured apply error when executeAgentTool throws', async () => {
    vi.mocked(completeChatForAgent).mockResolvedValueOnce(VALID_APP)
    vi.mocked(executeAgentTool).mockRejectedValueOnce(
      new ReferenceError("Cannot access 'fileEditPolicy' before initialization")
    )
    vi.mocked(executeAgentTool).mockResolvedValueOnce({
      ok: true,
      output: 'applied',
      patch: {
        id: 'p-css',
        path: CSS_PATH,
        content: 'x',
        summary: 'direct',
        diffLines: [],
        confidence: { score: 90, reasons: ['test'] },
        kind: 'full_file',
        action: 'update',
        reason: 'direct',
        uncertain: false,
      } as unknown as AgentPatch,
      applied: true,
    })

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(result.ok).toBe(false)
    expect(diagnostics.some((d) => d.includes('edit_apply_exception'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('fileEditPolicy'))).toBe(true)
    expect(completeChatForAgent).toHaveBeenCalled()
  })

  it('regenerates calculator App after empty response', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(VALID_APP)
      .mockResolvedValueOnce(VALID_CSS)

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(result.ok).toBe(true)
    expect(diagnostics.some((d) => d.includes('regenerationAttempt=1'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('finalApplied=true'))).toBe(true)
  })

  it('logs validation failure reason for invalid App.tsx', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValue(INVALID_APP)
      .mockResolvedValue(INVALID_APP)
      .mockResolvedValue(INVALID_APP)

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, offlineMode: true },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(result.ok).toBe(false)
    expect(result.patches).toHaveLength(0)
    expect(diagnostics.some((d) => d.includes(`validation file=${APP_PATH}`) && d.includes('passed=false'))).toBe(
      true
    )
    expect(diagnostics.some((d) => d.includes('reason='))).toBe(true)
  })

  it('keeps App patch when CSS fails (partial_applied)', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce(VALID_APP)
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, offlineMode: true },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(result.partialApplied).toBe(true)
    expect(result.patches).toHaveLength(1)
    expect(result.appliedPaths).toEqual([APP_PATH])
    expect(result.failureReason).toBeUndefined()
  })

  it('logs cloud fallback attempt when local fails', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(VALID_APP)
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(VALID_CSS)

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'test-key',
        cloudBoostDisabled: false,
      },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(diagnostics.some((d) => d.includes('cloudFallbackEnabled=true'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('cloud_fallback_begin provider=gemini'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('cloud_start') && d.includes('provider=gemini'))).toBe(true)
    expect(result.ok || result.partialApplied).toBe(true)
    expect(result.patches.length).toBeGreaterThan(0)
  })
})

describe('formatDirectGenAttemptLine', () => {
  it('formats failed validation with reason', () => {
    const line = formatDirectGenAttemptLine({
      path: APP_PATH,
      provider: 'ollama',
      model: 'qwen2.5-coder:7b',
      promptVariant: 'full',
      responseChars: 100,
      preview: 'export default',
      validation: 'failed',
      validationErrors: ['missing default export'],
      applied: false,
    })
    expect(line).toContain('validation=failed')
    expect(line).toContain('reason=missing default export')
  })
})

describe('validateRawFileContent', () => {
  it('rejects invalid app module', () => {
    const v = validateRawFileContent(APP_PATH, INVALID_APP, CALC_OBJECTIVE)
    expect(v.ok).toBe(false)
    expect(v.errors.length).toBeGreaterThan(0)
  })

  it('accepts calculator CSS after stripping leading css prefix', () => {
    const v = validateRawFileContent(CSS_PATH, `css ${VALID_CSS}`, CALC_OBJECTIVE)
    expect(v.ok).toBe(true)
    expect(v.cssLanguageLabelStripped).toBe(true)
    expect(v.content).not.toMatch(/^css\s/i)
  })
})

describe('formatCalculatorGenDiagnostic', () => {
  it('includes rejection fields', () => {
    const line = formatCalculatorGenDiagnostic({
      rejectedFile: APP_PATH,
      rejectionReasons: ['Missing calc-grid'],
      regenerationAttempt: 2,
      provider: 'ollama',
      finalApplied: false,
    })
    expect(line).toContain('rejectedFile=src/App.tsx')
    expect(line).toContain('regenerationAttempt=2')
    expect(line).toContain('provider=ollama')
    expect(line).toContain('finalApplied=false')
    expect(line).toContain('Missing calc-grid')
  })
})

describe('broadUiDirectPathsSatisfied', () => {
  it('requires every planned path', () => {
    expect(broadUiDirectPathsSatisfied([APP_PATH, CSS_PATH], [APP_PATH])).toBe(false)
  })
})

describe('shouldSkipBuildForBroadUiNoEdits', () => {
  it('skips build when broad UI has zero changed files', () => {
    expect(
      shouldSkipBuildForBroadUiNoEdits({
        objective: CALC_OBJECTIVE,
        changedFilesCount: 0,
      })
    ).toBe(true)
  })
})

describe('buildDirectFileUserPrompt', () => {
  it('asks for raw App.tsx without JSON', () => {
    const p = buildDirectFileUserPrompt(APP_PATH, CALC_OBJECTIVE)
    expect(p).toContain('complete contents of src/App.tsx')
    expect(p).toContain('No JSON')
    expect(p).toContain('./index.css')
    expect(p).toContain('never import')
  })

  it('includes validation failures on regeneration', () => {
    const p = buildDirectFileUserPrompt(APP_PATH, CALC_OBJECTIVE, {
      validationErrors: ['Missing calc-grid'],
      regenerationAttempt: 2,
    })
    expect(p).toContain('REJECTED')
    expect(p).toContain('Missing calc-grid')
    expect(p).toContain('Regeneration attempt 2')
  })
})

describe('normalizeDirectFileRaw', () => {
  it('strips markdown fences', () => {
    const raw = '```tsx\n' + VALID_APP + '\n```'
    expect(normalizeDirectFileRaw(raw)).toContain('export default function App')
  })
})

describe('targeted repair still uses edit_file JSON policy', () => {
  it('allows find+replace for surgical TS fix objective', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: 'Fix TS2339 on line 12 in App.tsx only',
      beforeContent: VALID_APP,
    })
    const result = validateEditFileForm(
      { path: APP_PATH, find: 'setDisplay', replace: 'setDisplay', summary: 'fix' },
      { fileEditPolicy: policy }
    )
    expect(result.ok).toBe(true)
  })
})

describe('requiredBroadUiDirectPaths', () => {
  it('orders App.tsx before index.css', () => {
    const paths = requiredBroadUiDirectPaths([APP_PATH, CSS_PATH])
    expect(paths[0]).toBe(APP_PATH)
  })
})
