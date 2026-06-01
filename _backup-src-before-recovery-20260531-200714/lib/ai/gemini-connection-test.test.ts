import { describe, expect, it } from 'vitest'
import {
  classifyGeminiConnectionFailure,
  geminiConnectionInlineLabel,
  geminiConnectionTestToStatusSnapshot,
  geminiTestUiKindToHealthState,
} from '@/lib/ai/gemini-connection-test'

describe('gemini-connection-test', () => {
  it('maps failure classes to inline labels', () => {
    expect(geminiConnectionInlineLabel('success')).toBe('Gemini connected')
    expect(geminiConnectionInlineLabel('auth')).toBe('Invalid API key')
    expect(geminiConnectionInlineLabel('rate_limited')).toBe('Gemini rate limited')
  })

  it('classifies HTTP failures', () => {
    expect(classifyGeminiConnectionFailure(401, 'API key not valid')).toBe('auth')
    expect(classifyGeminiConnectionFailure(404, 'Model not found')).toBe(
      'model_unavailable'
    )
    expect(classifyGeminiConnectionFailure(429, 'Resource exhausted')).toBe(
      'rate_limited'
    )
  })

  it('builds status snapshot for success', () => {
    const snap = geminiConnectionTestToStatusSnapshot({
      ok: true,
      message: 'Gemini connection verified',
      uiKind: 'success',
      requestedModel: 'gemini-2.5-flash',
      returnedModel: 'gemini-2.5-flash',
      content: 'OK',
      responseTimeMs: 120,
    })
    expect(snap.statusText).toBe('Gemini online')
    expect(geminiTestUiKindToHealthState('success')).toBe('online')
  })
})
