import { describe, expect, it } from 'vitest'
import { OLLAMA_NOT_RUNNING_CODE } from '@/lib/agent/provider-failure-classification'
import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'
import { CLOUD_GENERATION_TIMEOUT_CODE } from '@/lib/agent/cloud-direct-gen-timeout'
import { formatGreenfieldGenerationFailure } from '@/lib/agent/generation-failure'

/** Mirrors bundle aggregate failure reason when fetch returns null. */
function resolveBundleAggregateFailureReason(opts: {
  lastFetchFailureReason?: string
  providersTried: string[]
}): string {
  return (
    opts.lastFetchFailureReason ??
    (opts.providersTried.length === 0
      ? OLLAMA_NOT_RUNNING_CODE
      : LOCAL_GENERATION_TIMEOUT_CODE)
  )
}

describe('bundle aggregate failure reason', () => {
  it('uses ollama_not_running when fetch failed with Ollama offline', () => {
    const reason = resolveBundleAggregateFailureReason({
      lastFetchFailureReason: OLLAMA_NOT_RUNNING_CODE,
      providersTried: ['ollama'],
    })
    expect(reason).toBe(OLLAMA_NOT_RUNNING_CODE)
    expect(reason).not.toBe(LOCAL_GENERATION_TIMEOUT_CODE)

    const report = formatGreenfieldGenerationFailure({
      plannedPaths: ['src/lib/storage.ts', 'src/components/EntryForm.tsx'],
      appliedPaths: [],
      failed: [
        { path: 'src/lib/storage.ts', reason, provider: 'ollama' },
        { path: 'src/components/EntryForm.tsx', reason, provider: 'ollama' },
      ],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
    })
    expect(report).toContain('reason=ollama_not_running')
    expect(report).not.toContain('reason=local_generation_timeout')
    expect(report).toMatch(/ollama serve/i)
  })

  it('preserves each provider failure in the summary', () => {
    const report = formatGreenfieldGenerationFailure({
      plannedPaths: ['src/a.tsx', 'src/b.tsx'],
      appliedPaths: [],
      failed: [
        { path: 'src/a.tsx', reason: LOCAL_GENERATION_TIMEOUT_CODE, provider: 'ollama' },
        { path: 'src/b.tsx', reason: LOCAL_GENERATION_TIMEOUT_CODE, provider: 'ollama' },
      ],
      providersTried: ['gemini', 'groq', 'ollama'],
      lastProviderUsed: 'ollama',
      providerAttemptFailures: [
        { provider: 'gemini', reason: CLOUD_GENERATION_TIMEOUT_CODE },
        { provider: 'groq', reason: CLOUD_GENERATION_TIMEOUT_CODE },
        { provider: 'ollama', reason: LOCAL_GENERATION_TIMEOUT_CODE },
      ],
    })
    expect(report).toContain('Provider failed: gemini | reason=cloud_generation_timeout')
    expect(report).toContain('Provider failed: groq | reason=cloud_generation_timeout')
    expect(report).toContain('Provider failed: ollama | reason=local_generation_timeout')
  })
})
