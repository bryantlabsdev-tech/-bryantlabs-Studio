import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { StreamOptions } from '@/lib/ai/types'
import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/tool-loop/execute-tool', () => ({
  executeAgentTool: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import {
  runBroadUiDirectFileGeneration,
  validateRawFileContent,
} from '@/lib/agent/broad-ui-direct-generation'

const COUNTER_CONTROLS_PATH = 'src/components/CounterControls.tsx'
const APP_PATH = 'src/App.tsx'
const CSS_PATH = 'src/index.css'

const VALID_APP = `import { useState } from 'react'
import { CounterControls } from './components/CounterControls'
import './index.css'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="counter-shell">
      <div className="counter-display">{count}</div>
      <CounterControls
        onDecrease={() => setCount((c) => c - 1)}
        onReset={() => setCount(0)}
        onIncrease={() => setCount((c) => c + 1)}
      ></CounterControls>
    </div>
  )
}
`

const VALID_CSS = `.counter-shell { padding: 1rem; }
.counter-display { font-size: 2rem; }
.counter-actions { display: flex; gap: 0.5rem; }
.counter-btn { padding: 0.5rem 1rem; }
`

function isCloudRequest(options?: StreamOptions): boolean {
  return options?.forceCloud === true
}

describe('validateRawFileContent fixtures', () => {
  it('VALID_APP passes counter objective validation', () => {
    const v = validateRawFileContent(
      APP_PATH,
      VALID_APP,
      'Build a counter app from scratch'
    )
    expect(v.errors, v.errors.join('; ')).toEqual([])
    expect(v.ok).toBe(true)
  })
})

describe('runBroadUiDirectFileGeneration local timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(executeAgentTool).mockResolvedValue({
      ok: true,
      output: 'applied',
      patch: { path: COUNTER_CONTROLS_PATH, hunks: [] },
      applied: true,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('fires local_timeout when Ollama never resolves', async () => {
    vi.mocked(completeChatForAgent).mockImplementation(
      (_settings, _messages, options) => {
        if (!isCloudRequest(options)) {
          return new Promise<string>(() => {})
        }
        return Promise.resolve('')
      }
    )

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const pending = runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      sessionId: 's1',
      objective: 'Build a counter app from scratch',
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS_PATH],
      productBlueprintPaths: [COUNTER_CONTROLS_PATH],
      approvalMode: 'auto_safe',
      allowDiskApply: true,
      localTimeoutMs: 3000,
      preferSequentialFileGeneration: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    const assertion = expect(pending).resolves.toBeDefined()
    await vi.advanceTimersByTimeAsync(3000)
    await assertion

    expect(diagnostics.some((l) => l.includes('local_timeout_timer_started'))).toBe(true)
    expect(diagnostics.some((l) => l.includes('local_timeout'))).toBe(true)
  })

  it('does not apply templates when CounterControls local generation times out', async () => {
    vi.mocked(completeChatForAgent).mockImplementation(
      (_settings, _messages, options) => {
        if (isCloudRequest(options)) {
          return Promise.resolve('')
        }
        return new Promise<string>(() => {})
      }
    )

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const pending = runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      sessionId: 's1',
      objective: 'Build a counter app from scratch',
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS_PATH],
      productBlueprintPaths: [COUNTER_CONTROLS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set([COUNTER_CONTROLS_PATH]),
      allowDiskApply: true,
      localTimeoutMs: 2000,
      preferSequentialFileGeneration: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    await vi.advanceTimersByTimeAsync(2000)
    const result = await pending

    expect(diagnostics.some((l) => l.includes('local_timeout'))).toBe(true)
    expect(diagnostics.some((l) => l.includes('local_fallback_template_used'))).toBe(false)
    expect(diagnostics.some((l) => l.includes('generation-failure'))).toBe(true)
    expect(result.appliedPaths).not.toContain(COUNTER_CONTROLS_PATH)
    expect(result.ok).toBe(false)
    expect(result.failureReason).toContain('no template fallback')
  })

  it('continues to App.tsx when CounterControls succeeds after sequential fetch', async () => {
    vi.mocked(completeChatForAgent).mockImplementation((_settings, messages, options) => {
      if (isCloudRequest(options)) {
        return Promise.resolve('')
      }
      const user = messages.find((m) => m.role === 'user')?.content ?? ''
      if (user.includes(COUNTER_CONTROLS_PATH)) {
        return Promise.resolve(`export function CounterControls() { return <div className="counter-actions" /> }\n`)
      }
      if (user.includes(APP_PATH)) {
        return Promise.resolve(VALID_APP)
      }
      if (user.includes(CSS_PATH)) {
        return Promise.resolve(VALID_CSS)
      }
      return Promise.resolve('export default function Placeholder() { return null }\n')
    })

    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const pending = runBroadUiDirectFileGeneration({
      project,
      settings: { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      sessionId: 's1',
      objective: 'Build a counter app from scratch',
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS_PATH, APP_PATH, CSS_PATH],
      productBlueprintPaths: [COUNTER_CONTROLS_PATH, APP_PATH, CSS_PATH],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set([COUNTER_CONTROLS_PATH, APP_PATH, CSS_PATH]),
      allowDiskApply: true,
      localTimeoutMs: 2000,
      preferSequentialFileGeneration: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    await vi.advanceTimersByTimeAsync(2000)
    const result = await pending

    expect(
      diagnostics.some(
        (d) => d.includes(`start file=${APP_PATH}`) && d.includes('provider=ollama')
      )
    ).toBe(true)
    expect(result.appliedPaths).toContain(APP_PATH)
  })

  it('fetchRawFileContent returns local_generation_timeout error', async () => {
    vi.mocked(completeChatForAgent).mockImplementation(
      () => new Promise<string>(() => {})
    )

    const { fetchRawFileContent } = await import('@/lib/agent/broad-ui-direct-generation')
    const pending = fetchRawFileContent({
      settings: DEFAULT_SETTINGS,
      path: COUNTER_CONTROLS_PATH,
      objective: 'counter',
      useCloud: false,
      localTimeoutMs: 1000,
    })

    const assertion = expect(pending).resolves.toMatchObject({
      kind: 'error',
      error: LOCAL_GENERATION_TIMEOUT_CODE,
    })
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
  })
})
