import { describe, expect, it } from 'vitest'
import { normalizeOpenRouterProviderResponse } from '@/lib/ai/openrouter-connection-test'

describe('openrouter-connection-test', () => {
  it('normalizes JSON provider errors', () => {
    const { error, providerResponse } = normalizeOpenRouterProviderResponse(
      401,
      JSON.stringify({ error: { message: 'Invalid API key', code: 401 } })
    )
    expect(error).toContain('Invalid API key')
    expect(providerResponse).toContain('Invalid API key')
  })

  it('normalizes plain text errors', () => {
    const { error } = normalizeOpenRouterProviderResponse(502, 'Bad Gateway')
    expect(error).toContain('502')
    expect(error).toContain('Bad Gateway')
  })
})
