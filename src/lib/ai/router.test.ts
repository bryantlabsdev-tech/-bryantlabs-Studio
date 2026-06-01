import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { AIError } from '@/lib/ai/errors'
import { isCloudRateLimitError } from '@/lib/ai/cloud-rate-limit'
import {
  shouldUseGeminiCloud,
  shouldUseAnthropicCloud,
  shouldUseGroqCloud,
  shouldUseOpenRouterCloud,
  resolveProviderForRequest,
} from '@/lib/ai/router'

describe('AI provider routing', () => {
  const boostSettings = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'gemini_boost' as const,
    geminiApiKey: 'test-key-local-only',
    cloudBoostDisabled: false,
  }

  it('uses Ollama when provider is local only', () => {
    expect(
      shouldUseGeminiCloud(
        { ...DEFAULT_SETTINGS, aiProvider: 'ollama' },
        { requestKind: 'full_regeneration', forceCloud: true }
      )
    ).toBe(false)
  })

  it('uses Gemini for full regeneration when boost enabled', () => {
    expect(
      shouldUseGeminiCloud(boostSettings, { requestKind: 'full_regeneration' })
    ).toBe(true)
  })

  it('uses Gemini after repeated local failures', () => {
    expect(
      shouldUseGeminiCloud(boostSettings, {
        requestKind: 'tool_loop',
        localFailureCount: 2,
      })
    ).toBe(true)
  })

  it('respects cloud disabled kill switch', () => {
    expect(
      shouldUseGeminiCloud(
        { ...boostSettings, cloudBoostDisabled: true },
        { requestKind: 'full_regeneration', forceCloud: true }
      )
    ).toBe(false)
  })

  it('keeps lightweight chat on Ollama under boost', () => {
    expect(
      shouldUseGeminiCloud(boostSettings, { requestKind: 'chat' })
    ).toBe(false)
  })

  it('uses Gemini for parse recovery', () => {
    expect(
      shouldUseGeminiCloud(boostSettings, {
        requestKind: 'tool_loop',
        parseRecovery: true,
      })
    ).toBe(true)
  })
})

describe('OpenRouter routing', () => {
  const openrouterSettings = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'openrouter' as const,
    openrouterApiKey: 'sk-or-test',
    cloudBoostDisabled: false,
  }

  it('uses OpenRouter for heavy tasks when enabled', () => {
    expect(
      shouldUseOpenRouterCloud(openrouterSettings, { requestKind: 'full_regeneration' })
    ).toBe(true)
  })

  it('does not use OpenRouter when gemini is the default provider', () => {
    expect(
      shouldUseOpenRouterCloud(
        { ...DEFAULT_SETTINGS, aiProvider: 'gemini_boost', geminiApiKey: 'k' },
        { requestKind: 'full_regeneration' }
      )
    ).toBe(false)
  })

  it('does not use Gemini when openrouter is default', () => {
    expect(
      shouldUseGeminiCloud(openrouterSettings, { requestKind: 'full_regeneration' })
    ).toBe(false)
  })
})

describe('Groq routing', () => {
  const groqSettings = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'groq' as const,
    groqApiKey: 'gsk_test',
    cloudBoostDisabled: false,
  }

  it('uses Groq for heavy tasks when enabled', () => {
    expect(shouldUseGroqCloud(groqSettings, { requestKind: 'full_regeneration' })).toBe(
      true
    )
  })

  it('resolves groq provider', () => {
    const { provider, resolution } = resolveProviderForRequest(groqSettings, {
      requestKind: 'tool_loop',
      localFailureCount: 1,
    })
    expect(provider.id).toBe('groq')
    expect(resolution.providerId).toBe('groq')
  })

  it('prefers groq when agent bar override set', () => {
    const { provider } = resolveProviderForRequest(
      {
        ...DEFAULT_SETTINGS,
        aiProvider: 'gemini_boost',
        geminiApiKey: 'k',
        groqApiKey: 'g',
        cloudBoostDisabled: false,
      },
      {
        requestKind: 'full_regeneration',
        preferredCloud: 'groq',
        forceCloud: true,
        useAutoRouting: true,
      }
    )
    expect(provider.id).toBe('groq')
  })
})

describe('Anthropic routing', () => {
  const anthropicSettings = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'anthropic' as const,
    anthropicApiKey: 'sk-ant-test',
    cloudBoostDisabled: false,
  }

  it('uses Anthropic for heavy tasks when enabled', () => {
    expect(
      shouldUseAnthropicCloud(anthropicSettings, { requestKind: 'full_regeneration' })
    ).toBe(true)
  })

  it('resolves anthropic provider when preferredCloud is anthropic', () => {
    const { provider, resolution } = resolveProviderForRequest(anthropicSettings, {
      requestKind: 'full_regeneration',
      preferredCloud: 'anthropic',
      forceCloud: true,
      useAutoRouting: true,
    })
    expect(provider.id).toBe('anthropic')
    expect(resolution.providerId).toBe('anthropic')
  })
})

describe('cloud rate-limit codes', () => {
  it('groq rate limit is recognized', () => {
    expect(isCloudRateLimitError(new AIError('x', 'GROQ_RATE_LIMIT'))).toBe(true)
    expect(isCloudRateLimitError(new AIError('x', 'GEMINI_RATE_LIMIT'))).toBe(true)
    expect(isCloudRateLimitError(new AIError('x', 'ANTHROPIC_RATE_LIMIT'))).toBe(true)
  })
})
