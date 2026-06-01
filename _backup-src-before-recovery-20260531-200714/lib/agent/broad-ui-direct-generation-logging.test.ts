import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import {
  formatDirectGenApplyLog,
  formatDirectGenCloudStartLog,
  formatDirectGenProviderErrorLog,
  formatDirectGenResultLog,
  formatDirectGenValidationLog,
  resolveBroadUiDirectTargetPaths,
  runBroadUiDirectFileGeneration,
} from '@/lib/agent/broad-ui-direct-generation'

const APP_PATH = 'src/App.tsx'
const CSS_PATH = 'src/index.css'
const CALC_OBJECTIVE = 'Build a calculator app with keypad'

const VALID_APP = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div className="calc-shell">
      <output>{display}</output>
      <button type="button" onClick={() => setDisplay('1')}>1</button>
    </div>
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

describe('broad UI direct generation logging', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(executeAgentTool).mockResolvedValue({
      ok: true,
      output: 'applied',
      patch: {
        id: 'p1',
        path: APP_PATH,
        content: VALID_APP,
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
  })

  it('resolveBroadUiDirectTargetPaths uses defaults when allowlist empty', () => {
    const logs: string[] = []
    const { paths, usedDefaults } = resolveBroadUiDirectTargetPaths({
      allowedEditFiles: [],
      log: { onDiagnostic: (m) => logs.push(m) },
    })
    expect(usedDefaults).toBe(true)
    expect(paths).toEqual([APP_PATH, CSS_PATH])
    expect(logs.some((l) => l.includes('using_defaults='))).toBe(true)
  })

  it('emits start/result/validation/apply logs for App.tsx', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce(VALID_APP)
      .mockResolvedValueOnce('')

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    await runBroadUiDirectFileGeneration({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
      onStream: (_t, m) => diagnostics.push(m),
    })

    expect(
      diagnostics.some(
        (d) => d.includes(`start file=${APP_PATH}`) && d.includes('provider=ollama')
      )
    ).toBe(true)
    expect(diagnostics.some((d) => d.includes(`result file=${APP_PATH}`))).toBe(true)
    expect(diagnostics.some((d) => d.includes(`validation file=${APP_PATH}`) && d.includes('passed=true'))).toBe(true)
    expect(diagnostics.some((d) => d.includes(formatDirectGenApplyLog(APP_PATH, true)))).toBe(true)
  })

  it('logs provider_error on model failure', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent).mockRejectedValue(new Error('connection refused'))

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    await runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, offlineMode: true },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(
      diagnostics.some(
        (d) => d.includes('provider_error') && d.includes('connection refused')
      )
    ).toBe(true)
  })

  it('logs cloud_start and cloud_result on cloud fallback', async () => {
    const diagnostics: string[] = []
    vi.mocked(completeChatForAgent)
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(VALID_APP)

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    await runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, geminiApiKey: 'key', cloudBoostDisabled: false },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [],
      targetPaths: [APP_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(diagnostics.some((d) => d.includes(formatDirectGenCloudStartLog(APP_PATH, 'gemini')))).toBe(
      true
    )
    expect(diagnostics.some((d) => d.includes('cloud_result') && d.includes('provider=gemini'))).toBe(
      true
    )
  })

  it('logs internal_error when no paths remain to attempt', async () => {
    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    await runBroadUiDirectFileGeneration({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      allowedEditFiles: [],
      alreadyApplied: new Set([APP_PATH, CSS_PATH]),
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(diagnostics.some((d) => d.includes('internal_error'))).toBe(true)
  })
})

describe('direct gen log format helpers', () => {
  it('formats result with empty flag', () => {
    expect(formatDirectGenResultLog({
      path: APP_PATH,
      provider: 'ollama',
      chars: 0,
      empty: true,
      preview: '',
    })).toContain('empty=true')
  })

  it('formats validation failure', () => {
    expect(formatDirectGenValidationLog(APP_PATH, false, 'missing default export')).toContain(
      'passed=false'
    )
  })

  it('formats provider_error', () => {
    expect(formatDirectGenProviderErrorLog(APP_PATH, 'ollama', 'timeout')).toContain(
      'provider_error'
    )
  })
})
