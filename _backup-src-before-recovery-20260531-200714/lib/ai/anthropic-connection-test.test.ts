import { describe, expect, it, vi } from 'vitest'
import {
  normalizeAnthropicProviderResponse,
  testAnthropicConnection,
} from '@/lib/ai/anthropic-connection-test'

describe('anthropic-connection-test', () => {
  it('normalizes Anthropic JSON errors', () => {
    const { error, providerResponse } = normalizeAnthropicProviderResponse(
      401,
      JSON.stringify({ error: { message: 'invalid x-api-key', type: 'authentication_error' } })
    )
    expect(error).toContain('invalid x-api-key')
    expect(providerResponse).toContain('authentication_error')
  })

  it('returns structured network diagnostics on fetch failure', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await testAnthropicConnection('sk-ant-test', 'claude-3-5-sonnet-latest')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('Network')
      expect(result.diagnostics?.endpoint).toBe('https://api.anthropic.com/v1/messages')
      expect(result.diagnostics?.headers['x-api-key']).toBe('[REDACTED]')
      expect(result.diagnostics?.retryAttempted).toBe(true)
    }
    fetchMock.mockRestore()
  })

  it('maps not_found_error model failure to friendly message', () => {
    const { error } = normalizeAnthropicProviderResponse(
      404,
      JSON.stringify({
        error: {
          type: 'not_found_error',
          message: 'model claude-3-5-sonnet-latest not found',
        },
      })
    )
    expect(error).toBe('Invalid Anthropic model ID — choose another model')
  })
})
