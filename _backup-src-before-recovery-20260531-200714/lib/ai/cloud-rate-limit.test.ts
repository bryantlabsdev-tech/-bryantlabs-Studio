import { describe, expect, it } from 'vitest'
import {
  cloudProviderLabel,
  cloudRateLimitProviderFromError,
  isCloudRateLimitError,
  isCloudRateLimitResponse,
  parseRetryAfterHeader,
  parseRetryDelayFromMessage,
  resolveCloudRetrySeconds,
} from '@/lib/ai/cloud-rate-limit'
import { AIError } from '@/lib/ai/errors'

describe('cloud-rate-limit', () => {
  it('detects 429 and quota messages', () => {
    expect(isCloudRateLimitResponse(429, 'Too many requests')).toBe(true)
    expect(
      isCloudRateLimitResponse(503, 'The model is overloaded due to high demand')
    ).toBe(true)
    expect(
      isCloudRateLimitResponse(429, 'tokens per minute limit exceeded')
    ).toBe(true)
    expect(isCloudRateLimitResponse(500, 'Internal server error')).toBe(false)
  })

  it('parses Retry-After header and message delays', () => {
    expect(parseRetryAfterHeader('45')).toBe(45)
    expect(parseRetryDelayFromMessage('Please retry in 12.5 seconds')).toBe(13)
    expect(resolveCloudRetrySeconds('quota', '20')).toBe(20)
    expect(resolveCloudRetrySeconds('quota', null)).toBe(30)
  })

  it('identifies cloud rate-limit AIError codes', () => {
    const gemini = new AIError('Rate limited', 'GEMINI_RATE_LIMIT', 25)
    const openrouter = new AIError('Rate limited', 'OPENROUTER_RATE_LIMIT', 15)
    const anthropic = new AIError('Rate limited', 'ANTHROPIC_RATE_LIMIT', 10)
    expect(isCloudRateLimitError(gemini)).toBe(true)
    expect(isCloudRateLimitError(openrouter)).toBe(true)
    expect(isCloudRateLimitError(anthropic)).toBe(true)
    expect(cloudRateLimitProviderFromError(gemini)).toBe('gemini')
    expect(cloudRateLimitProviderFromError(openrouter)).toBe('openrouter')
    expect(cloudRateLimitProviderFromError(anthropic)).toBe('anthropic')
    expect(cloudProviderLabel('openrouter')).toBe('OpenRouter')
    expect(cloudProviderLabel('anthropic')).toBe('Anthropic Claude')
  })
})
