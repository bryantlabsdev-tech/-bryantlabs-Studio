import { describe, expect, it } from 'vitest'
import { AIError } from '@/lib/ai/errors'
import { OLLAMA_OFFLINE_MESSAGE } from '@/lib/ollama'
import { LocalDirectGenTimeoutError } from '@/lib/agent/local-direct-gen-timeout'
import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'
import {
  classifyOllamaGenerationFailure,
  classifyBroadUiProviderFailure,
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_FIX,
  runOllamaGenerationAfterHealth,
} from '@/lib/agent/provider-failure-classification'
import {
  OLLAMA_GENERATION_CONNECTION_LOST_LOG,
  OLLAMA_GENERATION_STARTED_LOG,
  OLLAMA_HEALTH_RECHECK_STARTED_LOG,
  OLLAMA_HEALTH_PASSED_LOG,
} from '@/lib/agent/ollama-provider-health'
import { suggestedFixForGenerationReason } from '@/lib/agent/generation-failure'

describe('Ollama generation classification after health', () => {
  it('health passes then connection refused => ollama_unstable not ollama_not_running', () => {
    const r = classifyOllamaGenerationFailure(new Error('fetch failed ECONNREFUSED'), {
      providerHealthPassed: true,
    })
    expect(r.reason).toBe(OLLAMA_UNSTABLE_CODE)
    expect(r.reason).not.toBe(OLLAMA_NOT_RUNNING_CODE)
    expect(suggestedFixForGenerationReason(r.reason)).toBe(OLLAMA_UNSTABLE_FIX)
    expect(OLLAMA_UNSTABLE_FIX).toContain('reachable during health check')
  })

  it('health never passes => ollama_not_running', () => {
    const r = classifyBroadUiProviderFailure(new Error('ECONNREFUSED'), false)
    expect(r.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
  })

  it('health passes then generation timeout => local_generation_timeout', () => {
    const err = new LocalDirectGenTimeoutError('bundle', 'ollama', 90_000)
    const r = classifyOllamaGenerationFailure(err, { providerHealthPassed: true })
    expect(r.reason).toBe(LOCAL_GENERATION_TIMEOUT_CODE)
    expect(r.reason).not.toBe(OLLAMA_NOT_RUNNING_CODE)
  })

  it('health passes then AI OLLAMA_OFFLINE => ollama_unstable', () => {
    const r = classifyOllamaGenerationFailure(
      new AIError(OLLAMA_OFFLINE_MESSAGE, 'OLLAMA_OFFLINE'),
      { providerHealthPassed: true }
    )
    expect(r.reason).toBe(OLLAMA_UNSTABLE_CODE)
  })

  it('classifyBroadUiProviderFailure with providerHealthPassed never returns not_running', () => {
    const r = classifyBroadUiProviderFailure(
      new Error('Ollama is not running. Open Terminal and run: ollama serve'),
      false,
      { providerHealthPassed: true }
    )
    expect(r.reason).toBe(OLLAMA_UNSTABLE_CODE)
  })
})

describe('runOllamaGenerationAfterHealth', () => {
  it('rechecks health and retries once on connection loss', async () => {
    const logs: string[] = []
    let runs = 0
    let rechecks = 0

    const result = await runOllamaGenerationAfterHealth(
      async () => {
        runs++
        if (runs === 1) throw new Error('ECONNREFUSED')
        return 'ok'
      },
      {
        onLog: (l) => logs.push(l),
        ctx: { providerHealthPassed: true },
        recheckHealth: async () => {
          rechecks++
          return { ok: true }
        },
        sleep: async () => {},
        retryDelayMs: 0,
      }
    )

    expect(result).toBe('ok')
    expect(runs).toBe(2)
    expect(rechecks).toBe(1)
    expect(logs).toContain(OLLAMA_GENERATION_STARTED_LOG)
    expect(logs).toContain(OLLAMA_GENERATION_CONNECTION_LOST_LOG)
    expect(logs).toContain(OLLAMA_HEALTH_RECHECK_STARTED_LOG)
    expect(logs.some((l) => l.includes('ollamaGenerationRetry=1'))).toBe(true)
  })

  it('classifies unstable when recheck fails', async () => {
    await expect(
      runOllamaGenerationAfterHealth(
        async () => {
          throw new Error('connection refused')
        },
        {
          ctx: { providerHealthPassed: true },
          recheckHealth: async () => ({ ok: false }),
          sleep: async () => {},
          retryDelayMs: 0,
        }
      )
    ).rejects.toMatchObject({ code: OLLAMA_UNSTABLE_CODE })

    const classified = classifyOllamaGenerationFailure(new Error('connection refused'), {
      providerHealthPassed: true,
    })
    expect(classified.reason).toBe(OLLAMA_UNSTABLE_CODE)
  })
})

describe('parse failure reason', () => {
  it('health passes then parse fails => bundle_parse_no_files (not ollama_not_running)', () => {
    const parseReason = 'bundle_parse_no_files'
    const r = classifyOllamaGenerationFailure(new Error(parseReason), {
      providerHealthPassed: true,
    })
    expect(r.reason).toBe(parseReason)
    expect(r.reason).not.toBe(OLLAMA_NOT_RUNNING_CODE)
  })
})
