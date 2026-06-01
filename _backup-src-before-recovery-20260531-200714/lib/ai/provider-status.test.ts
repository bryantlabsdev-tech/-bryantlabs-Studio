import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@/types'
import {
  formatProviderStatusText,
  isCloudProviderConfigured,
  preferenceToProviderId,
  resolveEffectiveAiProvider,
} from '@/lib/ai/provider-status'

function baseSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    id: 'settings',
    model: 'qwen2.5-coder:3b',
    codingModel: 'qwen2.5-coder:3b',
    generalModel: 'qwen2.5-coder:3b',
    temperature: 0.7,
    ollamaBaseUrl: 'http://localhost:11434',
    aiProvider: 'ollama',
    ...overrides,
  }
}

describe('provider-status', () => {
  it('maps settings preference to provider id', () => {
    expect(preferenceToProviderId('anthropic')).toBe('anthropic')
    expect(preferenceToProviderId('gemini_boost')).toBe('gemini')
  })

  it('respects agent override over settings', () => {
    const settings = baseSettings({ aiProvider: 'ollama' })
    expect(resolveEffectiveAiProvider(settings, 'groq_cloud')).toBe('groq')
  })

  it('detects cloud configuration from API keys', () => {
    const settings = baseSettings({
      aiProvider: 'groq',
      groqApiKey: 'gsk-test',
    })
    expect(isCloudProviderConfigured(settings, 'groq')).toBe(true)
    expect(isCloudProviderConfigured(settings, 'gemini')).toBe(false)
  })

  it('formats status labels', () => {
    expect(formatProviderStatusText('Claude', 'online')).toBe('Claude online')
    expect(formatProviderStatusText('Ollama', 'offline')).toBe('Ollama offline')
  })
})
