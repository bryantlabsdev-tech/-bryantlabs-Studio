import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  formatProviderLockEnabledLog,
  formatProviderSelectedWhenLocked,
  isProviderLockEnabled,
  shouldUseOllamaFallbackWhenLocked,
  resolveLockedGenerationProviderId,
  shouldUseLockedCloudRawFileSequence,
  shouldUseOllamaFallbackWhenLocked,
} from '@/lib/agent/provider-lock'
import {
  formatProviderFailedLog,
  selectGenerationProviders,
} from '@/lib/agent/provider-manager'
import { resolveCloudProviderList } from '@/lib/ai/cloud-provider-selection'

describe('provider-lock', () => {
  it('detects lock setting', () => {
    expect(isProviderLockEnabled({ ...DEFAULT_SETTINGS, providerLockEnabled: true })).toBe(
      true
    )
    expect(isProviderLockEnabled(DEFAULT_SETTINGS)).toBe(false)
  })

  it('formats lock logs', () => {
    expect(formatProviderLockEnabledLog(true)).toBe('providerLockEnabled=true')
    expect(formatProviderSelectedWhenLocked('groq')).toBe(
      'providerSelected=groq providerFallback=none reason=provider_locked'
    )
  })

  it('resolves locked groq override only', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      providerLockEnabled: true,
      groqApiKey: 'test-key',
      geminiApiKey: 'gemini-key',
    }
    expect(
      resolveLockedGenerationProviderId(settings, { agentOverride: 'groq_cloud' })
    ).toBe('groq')
    const cloud = resolveCloudProviderList(settings, { agentOverride: 'groq_cloud' })
    expect(cloud.providers).toEqual(['groq'])
  })

  it('selectGenerationProviders has no fallbacks when locked', () => {
    const sel = selectGenerationProviders(
      {
        ...DEFAULT_SETTINGS,
        providerLockEnabled: true,
        groqApiKey: 'k',
      },
      { agentOverride: 'groq_cloud' }
    )
    expect(sel.primary).toBe('groq')
    expect(sel.fallbacks).toEqual([])
    expect(sel.logLine).toContain('provider_locked')
  })

  it('uses raw single-file routing when locked to a cloud provider', () => {
    expect(
      shouldUseLockedCloudRawFileSequence(
        {
          ...DEFAULT_SETTINGS,
          providerLockEnabled: true,
          geminiApiKey: 'key',
        },
        11,
        { agentOverride: 'gemini_cloud_boost' }
      )
    ).toBe(true)
    expect(shouldUseLockedCloudRawFileSequence(DEFAULT_SETTINGS, 11)).toBe(false)
  })

  it('skips Ollama fallback when locked to a cloud provider', () => {
    expect(
      shouldUseOllamaFallbackWhenLocked(
        {
          ...DEFAULT_SETTINGS,
          providerLockEnabled: true,
          anthropicApiKey: 'key',
        },
        { agentOverride: 'anthropic_cloud' }
      )
    ).toBe(false)
    expect(
      shouldUseOllamaFallbackWhenLocked({
        ...DEFAULT_SETTINGS,
        providerLockEnabled: true,
        aiProvider: 'ollama',
      })
    ).toBe(true)
    expect(shouldUseOllamaFallbackWhenLocked(DEFAULT_SETTINGS)).toBe(true)
  })

  it('formatProviderFailedLog shows locked fallback none', () => {
    expect(
      formatProviderFailedLog('groq', 'rate_limited', 'gemini', { providerLocked: true })
    ).toBe(
      'providerFailed=groq reason=rate_limited providerFallback=none reason=provider_locked'
    )
  })
})
