import { describe, expect, it } from 'vitest'
import { normalizeGroqProviderResponse } from '@/lib/ai/groq-connection-test'

describe('groq-connection-test', () => {
  it('normalizes JSON errors', () => {
    const { error, providerResponse } = normalizeGroqProviderResponse(
      401,
      JSON.stringify({ error: { message: 'Invalid API Key', type: 'invalid_request_error' } })
    )
    expect(error).toContain('Invalid API Key')
    expect(providerResponse).toContain('invalid_request_error')
  })
})
