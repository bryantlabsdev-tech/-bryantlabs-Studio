import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { StreamOptions } from '@/lib/ai/types'
import {
  CLOUD_GENERATION_TIMEOUT_CODE,
  formatCloudFallbackLocalLog,
} from '@/lib/agent/cloud-direct-gen-timeout'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/tool-loop/execute-tool', () => ({
  executeAgentTool: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import { runBroadUiDirectFileGeneration } from '@/lib/agent/broad-ui-direct-generation'

const COUNTER_CONTROLS = 'src/components/CounterControls.tsx'
const COUNTER_OBJECTIVE = 'Build a counter app from scratch with increment and decrement'

const VALID_CONTROLS = `export function CounterControls() {
  return (
    <div className="counter-controls">
      <button type="button">+</button>
      <button type="button">-</button>
    </div>
  )
}
`

function isCloudDirectRequest(options?: StreamOptions): boolean {
  return options?.forceCloud === true
}

describe('runBroadUiDirectFileGeneration greenfield cloud timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(executeAgentTool).mockResolvedValue({
      ok: true,
      output: 'applied',
      patch: { path: COUNTER_CONTROLS, hunks: [] },
      applied: true,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('times out hanging gemini, logs cloud_timeout, and falls back to local', async () => {
    vi.mocked(completeChatForAgent).mockImplementation(
      (_settings, _messages, options) => {
        if (isCloudDirectRequest(options)) {
          return new Promise<string>(() => {})
        }
        return Promise.resolve(VALID_CONTROLS)
      }
    )

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const pending = runBroadUiDirectFileGeneration({
      project,
      settings: {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'test-key',
        cloudBoostDisabled: false,
      },
      sessionId: 's1',
      objective: COUNTER_OBJECTIVE,
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS],
      productBlueprintPaths: [COUNTER_CONTROLS],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set([COUNTER_CONTROLS]),
      allowDiskApply: true,
      cloudTimeoutMs: 2000,
      preferSequentialFileGeneration: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    await vi.advanceTimersByTimeAsync(2000)
    const result = await pending

    expect(
      diagnostics.some(
        (d) => d.includes('paths_resolved') && d.includes(`paths=${COUNTER_CONTROLS}`)
      )
    ).toBe(true)
    expect(diagnostics.some((d) => d.includes('greenfield_cloud_first=true'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('cloud_timeout_timer_started'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('cloud_timeout'))).toBe(true)
    expect(diagnostics.some((d) => d.includes(formatCloudFallbackLocalLog(COUNTER_CONTROLS)))).toBe(
      true
    )
    expect(
      diagnostics.some(
        (d) =>
          d.includes(`start file=${COUNTER_CONTROLS}`) && d.includes('provider=gemini')
      )
    ).toBe(true)

    const cloudCalls = vi.mocked(completeChatForAgent).mock.calls.filter((c) =>
      isCloudDirectRequest(c[2])
    )
    const localCalls = vi.mocked(completeChatForAgent).mock.calls.filter(
      (c) => !isCloudDirectRequest(c[2])
    )
    expect(cloudCalls.length).toBe(1)
    expect(localCalls.length).toBeGreaterThan(0)
    expect(result.appliedPaths).toContain(COUNTER_CONTROLS)

    expect(cloudCalls.length).toBe(1)

    const fallbackIdx = diagnostics.findIndex((d) =>
      d.includes(formatCloudFallbackLocalLog(COUNTER_CONTROLS))
    )
    expect(fallbackIdx).toBeGreaterThanOrEqual(0)
    const geminiAfterFallback = diagnostics
      .slice(fallbackIdx + 1)
      .filter(
        (d) =>
          d.includes(`start file=${COUNTER_CONTROLS}`) && d.includes('provider=gemini')
      )
    expect(geminiAfterFallback.length).toBe(0)
  })

  it('ends cleanly when cloud and local both fail', async () => {
    vi.mocked(completeChatForAgent).mockImplementation((_settings, _messages, options) => {
      if (isCloudDirectRequest(options)) {
        return new Promise<string>(() => {})
      }
      return Promise.reject(new Error('ollama unreachable'))
    })

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const pending = runBroadUiDirectFileGeneration({
      project,
      settings: {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'test-key',
        cloudBoostDisabled: false,
      },
      sessionId: 's1',
      objective: COUNTER_OBJECTIVE,
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS],
      productBlueprintPaths: [COUNTER_CONTROLS],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
      cloudTimeoutMs: 1500,
      preferSequentialFileGeneration: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    await vi.advanceTimersByTimeAsync(1500)
    await vi.advanceTimersByTimeAsync(1500)
    const result = await pending

    expect(diagnostics.some((d) => d.includes('cloud_timeout'))).toBe(true)
    expect(diagnostics.some((d) => d.includes('cloud_fallback_local'))).toBe(true)
    expect(result.ok).toBe(false)
    expect(result.failureReason).toBeTruthy()
    expect(
      diagnostics.some(
        (d) =>
          d.includes(CLOUD_GENERATION_TIMEOUT_CODE) ||
          d.includes('cloud_generation_failed')
      )
    ).toBe(true)
  })
})
