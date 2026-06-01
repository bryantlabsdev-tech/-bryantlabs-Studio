import { describe, expect, it, vi } from 'vitest'
import { anthropicProvider } from '@/lib/ai/providers/anthropic-provider'
import { DEFAULT_SETTINGS } from '@/types'

describe('anthropic-provider', () => {
  it('formats Anthropic messages payload with top-level system', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'claude-3-5-sonnet-latest',
            content: [{ type: 'text', text: '{"ok":true}' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'anthropic' as const,
      anthropicApiKey: 'sk-ant-test',
      anthropicModel: 'claude-sonnet-4-20250514',
    }
    const messages = [
      { role: 'system' as const, content: 'system rules' },
      { role: 'user' as const, content: 'Reply with json' },
    ]
    const text = await anthropicProvider.streamChatCompletion(
      settings,
      messages,
      () => {},
      { format: 'json' }
    )
    expect(text.text).toContain('{"ok":true}')
    const request = fetchMock.mock.calls[0]?.[1]
    const body = JSON.parse(String(request && 'body' in request ? request.body : '{}')) as {
      system?: string
      messages?: Array<{ role: string }>
      model?: string
    }
    expect(body.system).toBe('system rules')
    expect(body.messages?.[0]?.role).toBe('user')
    expect(body.model).toBe('claude-sonnet-4-20250514')
    expect((body as Record<string, unknown>).temperature).toBeUndefined()
    fetchMock.mockRestore()
  })

  it('keeps temperature for models that support it', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'claude-3-7-sonnet-latest',
            content: [{ type: 'text', text: 'OK' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'anthropic' as const,
      anthropicApiKey: 'sk-ant-test',
      anthropicModel: 'claude-3-7-sonnet-latest',
    }
    await anthropicProvider.streamChatCompletion(settings, [{ role: 'user', content: 'Reply OK' }], () => {})
    const request = fetchMock.mock.calls[0]?.[1]
    const body = JSON.parse(String(request && 'body' in request ? request.body : '{}')) as Record<string, unknown>
    expect(body.temperature).toBeTypeOf('number')
    fetchMock.mockRestore()
  })

  it('never sends temperature in final body for unsupported models', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            content: [{ type: 'text', text: 'OK' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'anthropic' as const,
      anthropicApiKey: 'sk-ant-test',
      anthropicModel: 'claude-sonnet-4-20250514',
    }
    await anthropicProvider.streamChatCompletion(
      settings,
      [{ role: 'user', content: 'Reply OK' }],
      () => {},
      { temperature: 0.9 }
    )
    const request = fetchMock.mock.calls[0]?.[1]
    const bodyString = String(request && 'body' in request ? request.body : '{}')
    expect(bodyString).not.toContain('"temperature"')
    fetchMock.mockRestore()
  })

  it('uses effective custom model id and strips temperature for Claude 4 custom ids', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'claude-opus-4-7',
            content: [{ type: 'text', text: 'OK' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'anthropic' as const,
      anthropicApiKey: 'sk-ant-test',
      anthropicModel: 'claude-3-7-sonnet-latest',
      anthropicCustomModelId: 'claude-opus-4-7',
    }
    await anthropicProvider.streamChatCompletion(settings, [{ role: 'user', content: 'Reply OK' }], () => {})
    const request = fetchMock.mock.calls[0]?.[1]
    const bodyString = String(request && 'body' in request ? request.body : '{}')
    const body = JSON.parse(bodyString) as Record<string, unknown>
    expect(body.model).toBe('claude-opus-4-7')
    expect(bodyString).not.toContain('"temperature"')
    fetchMock.mockRestore()
  })
})
