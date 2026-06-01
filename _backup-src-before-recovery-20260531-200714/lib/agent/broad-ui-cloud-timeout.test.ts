import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  CLOUD_GENERATION_TIMEOUT_CODE,
  formatCloudTimeoutLog,
} from '@/lib/agent/cloud-direct-gen-timeout'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { fetchRawFileContent } from '@/lib/agent/broad-ui-direct-generation'

describe('fetchRawFileContent cloud timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(completeChatForAgent).mockImplementation(
      () => new Promise<string>(() => {})
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('times out cloud fetch and logs cloud_timeout', async () => {
    const logs: string[] = []
    const pending = fetchRawFileContent({
      settings: { ...DEFAULT_SETTINGS, geminiModel: 'gemini-2.5-pro' },
      path: 'src/App.tsx',
      objective: 'Build counter app',
      useCloud: true,
      providerId: 'gemini',
      cloudTimeoutMs: 2000,
      log: { onDiagnostic: (m) => logs.push(m) },
    })

    const assertion = expect(pending).resolves.toMatchObject({
      kind: 'error',
      error: CLOUD_GENERATION_TIMEOUT_CODE,
    })
    await vi.advanceTimersByTimeAsync(2000)
    await assertion
    expect(logs.some((l) => l.includes('cloud_timeout_timer_started'))).toBe(true)
    expect(logs.some((l) => l.includes('cloud_timeout'))).toBe(true)
    expect(logs.some((l) => l.includes('elapsedMs='))).toBe(true)
  })

  it('does not timeout local (non-cloud) fetch', async () => {
    vi.useRealTimers()
    vi.mocked(completeChatForAgent).mockResolvedValue(
      'export default function App() { return <div /> }'
    )

    const outcome = await fetchRawFileContent({
      settings: DEFAULT_SETTINGS,
      path: 'src/App.tsx',
      objective: 'test',
      useCloud: false,
      cloudTimeoutMs: 50,
    })

    expect(outcome.kind).toBe('ok')
  })
})
