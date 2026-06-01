import { describe, expect, it } from 'vitest'
import {
  checkOllamaProviderHealthWithRetry,
  OLLAMA_HEALTH_BASE_URLS,
  OLLAMA_HEALTH_MAX_ROUNDS,
  OLLAMA_HEALTH_PASSED_LOG,
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_UNSTABLE_CODE,
} from '@/lib/agent/ollama-provider-health'
import {
  classifyBroadUiProviderFailure,
  OLLAMA_UNSTABLE_FIX,
  runOllamaGenerationAfterHealth,
  OllamaUnstableConnectionError,
} from '@/lib/agent/provider-failure-classification'
import { suggestedFixForGenerationReason } from '@/lib/agent/generation-failure'

describe('checkOllamaProviderHealthWithRetry', () => {
  it('succeeds on later attempt after transient failures and marks unstable', async () => {
    const logs: string[] = []
    let calls = 0
    const probe = async () => {
      calls++
      if (calls < 3) return { ok: false as const, reason: 'econnrefused' }
      return { ok: true as const }
    }

    const result = await checkOllamaProviderHealthWithRetry({
      onLog: (l) => logs.push(l),
      probe: async () => probe(),
      sleep: async () => {},
      maxRounds: OLLAMA_HEALTH_MAX_ROUNDS,
      retryDelayMs: 0,
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.connectionUnstable).toBe(true)
      expect(result.resolvedUrl).toBeTruthy()
    }
    expect(logs[0]).toContain('providerHealthCheckStarted provider=ollama')
    expect(logs).toContain('ollamaHealthAttempt=1')
    expect(logs.some((l) => l.startsWith('ollamaHealthAttemptFailed'))).toBe(true)
    expect(logs).toContain('ollamaHealthAttempt=2')
    expect(logs.some((l) => l.startsWith('ollamaHealthAttemptPassed'))).toBe(true)
    expect(logs).toContain('ollamaConnectionUnstable=true')
    expect(logs.some((l) => l.startsWith('providerHealth=ollama ok=true'))).toBe(true)
    expect(logs).toContain(OLLAMA_HEALTH_PASSED_LOG)
  })

  it('succeeds cleanly without unstable flag when first probe passes', async () => {
    const logs: string[] = []
    const result = await checkOllamaProviderHealthWithRetry({
      onLog: (l) => logs.push(l),
      probe: async () => ({ ok: true }),
      maxRounds: 1,
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.connectionUnstable).toBe(false)
    }
    expect(logs).not.toContain('ollamaConnectionUnstable=true')
  })

  it('returns ollama_not_running only when every check fails', async () => {
    const logs: string[] = []
    const result = await checkOllamaProviderHealthWithRetry({
      onLog: (l) => logs.push(l),
      probe: async () => ({ ok: false, reason: 'econnrefused' }),
      sleep: async () => {},
      maxRounds: 3,
      retryDelayMs: 0,
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
    }
    const attempts = logs.filter((l) => /^ollamaHealthAttempt=\d+$/.test(l))
    expect(attempts.length).toBe(OLLAMA_HEALTH_BASE_URLS.length * 3)
    expect(logs.some((l) => l.includes(`reason=${OLLAMA_NOT_RUNNING_CODE}`))).toBe(true)
    expect(logs).not.toContain('ollamaConnectionUnstable=true')
  })

  it('tries localhost before 127.0.0.1 on first round', async () => {
    const order: string[] = []
    let calls = 0
    await checkOllamaProviderHealthWithRetry({
      onLog: () => {},
      probe: async (base) => {
        order.push(base)
        calls++
        return calls === 1 ? { ok: false, reason: 'econnrefused' } : { ok: true }
      },
      maxRounds: 1,
    })
    expect(order[0]).toContain('localhost')
    expect(order[1]).toContain('127.0.0.1')
  })
})

describe('runOllamaGenerationAfterHealth', () => {
  it('retries generation once after health recheck then succeeds', async () => {
    let runs = 0
    const out = await runOllamaGenerationAfterHealth(
      async () => {
        runs++
        if (runs === 1) throw new Error('fetch failed ECONNREFUSED 127.0.0.1:11434')
        return 'ok'
      },
      {
        ctx: { providerHealthPassed: true },
        recheckHealth: async () => ({ ok: true }),
        sleep: async () => {},
        retryDelayMs: 0,
      }
    )
    expect(out).toBe('ok')
    expect(runs).toBe(2)
  })

  it('throws ollama_unstable when both generation attempts fail after health passed', async () => {
    await expect(
      runOllamaGenerationAfterHealth(
        async () => {
          throw new Error('ECONNREFUSED')
        },
        {
          ctx: { providerHealthPassed: true },
          recheckHealth: async () => ({ ok: false }),
          sleep: async () => {},
          retryDelayMs: 0,
        }
      )
    ).rejects.toBeInstanceOf(OllamaUnstableConnectionError)

    expect(
      classifyBroadUiProviderFailure(new OllamaUnstableConnectionError(), false, {
        providerHealthPassed: true,
      }).reason
    ).toBe(OLLAMA_UNSTABLE_CODE)
    expect(suggestedFixForGenerationReason(OLLAMA_UNSTABLE_CODE)).toBe(OLLAMA_UNSTABLE_FIX)
  })

  it('classifies post-health connection errors as unstable not not_running', () => {
    const r = classifyBroadUiProviderFailure(new Error('ECONNREFUSED'), false, {
      providerHealthPassed: true,
    })
    expect(r.reason).toBe(OLLAMA_UNSTABLE_CODE)
  })
})
