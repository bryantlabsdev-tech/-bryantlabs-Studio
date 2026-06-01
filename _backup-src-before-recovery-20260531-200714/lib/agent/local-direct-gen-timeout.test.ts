import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS,
  formatLocalTimeoutLog,
  formatLocalTimeoutTimerStartedLog,
  invokeWithLocalFileTimeout,
  LocalDirectGenTimeoutError,
  LOCAL_GENERATION_TIMEOUT_CODE,
} from '@/lib/agent/local-direct-gen-timeout'

describe('local direct gen timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects when invoke never resolves', async () => {
    const logs: string[] = []
    const pending = invokeWithLocalFileTimeout(
      () => new Promise<string>(() => {}),
      {
        path: 'src/components/CounterControls.tsx',
        provider: 'ollama',
        timeoutMs: 2000,
        onTimeout: (ms) => {
          logs.push(formatLocalTimeoutLog('src/components/CounterControls.tsx', 'ollama', ms))
        },
      }
    )

    const assertion = expect(pending).rejects.toThrow(LocalDirectGenTimeoutError)
    await vi.advanceTimersByTimeAsync(2000)
    await assertion
    expect(logs.some((l) => l.includes('local_timeout'))).toBe(true)
    expect(logs[0]).toMatch(/elapsedMs=\d+/)
  })

  it('default timeout is 90 seconds', () => {
    expect(DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS).toBe(90_000)
  })

  it('timeout error code is local_generation_timeout', () => {
    const err = new LocalDirectGenTimeoutError('src/App.tsx', 'ollama', 90_000)
    expect(err.message).toBe(LOCAL_GENERATION_TIMEOUT_CODE)
  })
})

describe('local timeout log format', () => {
  it('formats timer started line', () => {
    expect(
      formatLocalTimeoutTimerStartedLog('src/App.tsx', 'ollama', 90_000)
    ).toContain('local_timeout_timer_started')
    expect(
      formatLocalTimeoutTimerStartedLog('src/App.tsx', 'ollama', 90_000)
    ).toContain('timeoutMs=90000')
  })
})
