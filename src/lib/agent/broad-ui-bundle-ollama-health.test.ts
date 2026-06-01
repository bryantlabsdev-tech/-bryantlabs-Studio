import { describe, expect, it } from 'vitest'
import * as providerClassification from '@/lib/agent/provider-failure-classification'

describe('broad-ui bundle Ollama health', () => {
  it('exports ensureOllamaForLocalBundle for bundle preflight', () => {
    expect(providerClassification.ensureOllamaForLocalBundle).toBeTypeOf('function')
    expect(providerClassification.runEnsureOllamaForLocalBundle).toBeTypeOf('function')
  })

  it('passes health check when Ollama preflight succeeds', async () => {
    const result = await providerClassification.runEnsureOllamaForLocalBundle(
      async () => ({ ok: true })
    )
    expect(result.ok).toBe(true)
  })
})
