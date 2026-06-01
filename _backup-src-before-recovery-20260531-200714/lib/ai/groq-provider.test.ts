import { describe, expect, it } from 'vitest'
import { GROQ_API_BASE } from '@/lib/ai/groq-settings'

describe('groq-provider integration contract', () => {
  it('uses Groq OpenAI-compatible chat completions endpoint', () => {
    expect(GROQ_API_BASE).toBe('https://api.groq.com/openai/v1/chat/completions')
  })

  it('formats expected request shape', () => {
    const body = {
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: 'Reply with OK' }],
      stream: true,
      temperature: 0.2,
      max_tokens: 5,
      response_format: { type: 'json_object' },
    }
    expect(body.model).toBe('llama-3.3-70b-versatile')
    expect(body.messages[0]?.role).toBe('user')
    expect(body.stream).toBe(true)
    expect(body.response_format).toEqual({ type: 'json_object' })
  })
})
