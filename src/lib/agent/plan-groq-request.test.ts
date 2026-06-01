import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { resolveProviderForRequest } from '@/lib/ai/router'
import { applyAgentProviderOverride } from '@/lib/agent/agent-ai'

describe('Groq planner request options', () => {
  it('routes plan requests to Groq when configured', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'groq' as const,
      groqApiKey: 'gsk_test',
      cloudBoostDisabled: false,
    }
    const opts = applyAgentProviderOverride(
      { requestKind: 'plan', format: 'json', multiFile: true },
      'settings_default'
    )
    const { resolution } = resolveProviderForRequest(settings, opts)
    expect(resolution.providerId).toBe('groq')
    expect(opts.format).toBe('json')
  })

  it('groq provider sends response_format json_object when format is json', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              'data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n'
            )
          )
          controller.close()
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const { groqProvider } = await import('@/lib/ai/providers/groq-provider')
    await groqProvider.streamChatCompletion(
      { ...DEFAULT_SETTINGS, groqApiKey: 'gsk_test' },
      [{ role: 'user', content: 'plan' }],
      () => {},
      { format: 'json', requestKind: 'plan' }
    )

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))
    expect(body.response_format).toEqual({ type: 'json_object' })

    vi.unstubAllGlobals()
  })
})
