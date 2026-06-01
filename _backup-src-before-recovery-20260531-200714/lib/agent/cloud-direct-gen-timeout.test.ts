import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  CLOUD_GENERATION_TIMEOUT_CODE,
  CloudDirectGenTimeoutError,
  DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS,
  formatCloudTimeoutLog,
  formatCloudTimeoutTimerStartedLog,
  invokeWithCloudFileTimeout,
  isCloudDirectGenTimeoutError,
} from '@/lib/agent/cloud-direct-gen-timeout'

describe('cloud direct gen timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects when invoke never resolves', async () => {
    const logs: string[] = []
    const pending = invokeWithCloudFileTimeout(
      () => new Promise<string>(() => {}),
      {
        path: 'src/App.tsx',
        provider: 'gemini',
        timeoutMs: 1000,
        onTimerStarted: () => {
          logs.push(formatCloudTimeoutTimerStartedLog('src/App.tsx', 'gemini', 1000))
        },
        onTimeout: (ms) => {
          logs.push(formatCloudTimeoutLog('src/App.tsx', 'gemini', ms))
        },
      }
    )

    const assertion = expect(pending).rejects.toThrow(CloudDirectGenTimeoutError)
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
    expect(logs.some((l) => l.includes('cloud_timeout_timer_started'))).toBe(true)
    expect(logs.some((l) => l.match(/cloud_timeout.*elapsedMs=\d+/))).toBe(true)
  })

  it('resolves when invoke completes before timeout', async () => {
    const result = await invokeWithCloudFileTimeout(
      async () => {
        await vi.advanceTimersByTimeAsync(10)
        return 'ok'
      },
      { path: 'src/index.css', provider: 'gemini', timeoutMs: 5000 }
    )
    expect(result).toBe('ok')
  })

  it('passes abort signal to invoke', async () => {
    let seenSignal = false
    const pending = invokeWithCloudFileTimeout(
      async ({ signal }) => {
        seenSignal = signal instanceof AbortSignal
        return new Promise<string>(() => {})
      },
      { path: 'src/App.tsx', provider: 'gemini', timeoutMs: 500 }
    )
    const assertion = expect(pending).rejects.toThrow(CloudDirectGenTimeoutError)
    await vi.advanceTimersByTimeAsync(500)
    await assertion
    expect(seenSignal).toBe(true)
  })

  it('identifies timeout errors', () => {
    const err = new CloudDirectGenTimeoutError('src/App.tsx', 'gemini', 45000)
    expect(isCloudDirectGenTimeoutError(err)).toBe(true)
    expect(err.message).toBe(CLOUD_GENERATION_TIMEOUT_CODE)
  })

  it('default timeout is 45 seconds', () => {
    expect(DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS).toBe(45_000)
  })
})
