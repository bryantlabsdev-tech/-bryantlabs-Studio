import { describe, expect, it } from 'vitest'
import { AIError } from '@/lib/ai/errors'
import { classifyProviderError } from '@/lib/ai/provider-diagnostics'

describe('provider-diagnostics groq', () => {
  it('classifies Groq rate limit', () => {
    const c = classifyProviderError(
      new AIError('Rate limit', 'GROQ_RATE_LIMIT', 30)
    )
    expect(c?.kind).toBe('rate_limited')
    expect(c?.provider).toBe('groq')
  })

  it('classifies Groq invalid key and quota', () => {
    expect(
      classifyProviderError(new AIError('bad key', 'GROQ_INVALID_KEY'))?.kind
    ).toBe('invalid_key')
    expect(
      classifyProviderError(new AIError('quota', 'GROQ_QUOTA_EXCEEDED'))?.kind
    ).toBe('quota_exceeded')
  })
})

describe('provider-diagnostics anthropic', () => {
  it('classifies Anthropic invalid key, rate limit, model unavailable', () => {
    expect(
      classifyProviderError(new AIError('bad key', 'ANTHROPIC_INVALID_KEY'))?.kind
    ).toBe('invalid_key')
    expect(
      classifyProviderError(new AIError('rate', 'ANTHROPIC_RATE_LIMIT', 20))?.kind
    ).toBe('rate_limited')
    expect(
      classifyProviderError(new AIError('missing model', 'ANTHROPIC_MODEL_UNAVAILABLE'))?.kind
    ).toBe('model_unavailable')
  })
})
