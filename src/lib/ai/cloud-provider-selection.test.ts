import { describe, expect, it, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  formatCloudProviderSelectionLogLines,
  getAnthropicCloudExclusionReason,
  listConfiguredCloudProviderIds,
  normalizeProviderSelectionInput,
  resolveCloudProviderList,
} from '@/lib/ai/cloud-provider-selection'
import { useAgentRunStore } from '@/store/useAgentRunStore'

describe('normalizeProviderSelectionInput', () => {
  it('maps Claude and Anthropic variants to anthropic', () => {
    expect(normalizeProviderSelectionInput('Claude')).toBe('anthropic')
    expect(normalizeProviderSelectionInput('Anthropic')).toBe('anthropic')
    expect(normalizeProviderSelectionInput('claude')).toBe('anthropic')
    expect(normalizeProviderSelectionInput('anthropic')).toBe('anthropic')
  })
})

describe('resolveCloudProviderList', () => {
  beforeEach(() => {
    useAgentRunStore.setState({ activeRun: null })
  })

  const allKeysSettings = {
    ...DEFAULT_SETTINGS,
    cloudBoostDisabled: false,
    geminiApiKey: 'gem-key',
    groqApiKey: 'groq-key',
    anthropicApiKey: 'sk-ant-test',
    anthropicModel: 'claude-sonnet-4-20250514',
    openrouterApiKey: 'or-key',
  }

  it('includes anthropic when key exists even if aiProvider is groq', () => {
    const result = resolveCloudProviderList({
      ...allKeysSettings,
      aiProvider: 'groq',
    })
    expect(result.providers).toContain('anthropic')
    expect(result.providers).toEqual(['groq', 'gemini', 'anthropic', 'openrouter'])
  })

  it('puts anthropic first when composer override is anthropic_cloud', () => {
    const result = resolveCloudProviderList(
      { ...allKeysSettings, aiProvider: 'groq' },
      { agentOverride: 'anthropic_cloud' }
    )
    expect(result.providers[0]).toBe('anthropic')
    expect(result.selectedProviderRaw).toBe('Claude')
    expect(result.selectedProviderNormalized).toBe('anthropic')
  })

  it('puts anthropic first when settings aiProvider is anthropic', () => {
    const result = resolveCloudProviderList({
      ...allKeysSettings,
      aiProvider: 'anthropic',
    })
    expect(result.providers[0]).toBe('anthropic')
    expect(result.selectedProviderNormalized).toBe('anthropic')
  })

  it('emits expected selection logs', () => {
    const result = resolveCloudProviderList({
      ...allKeysSettings,
      aiProvider: 'anthropic',
    })
    const lines = formatCloudProviderSelectionLogLines(result)
    expect(lines).toContain('selectedProviderRaw=Anthropic Claude')
    expect(lines).toContain('selectedProviderNormalized=anthropic')
    expect(lines).toContain('cloudProviders=anthropic,gemini,groq,openrouter')
    expect(lines).not.toContain('providerSelected=')
  })

  it('logs anthropic exclusion reason when preferred but unavailable', () => {
    const result = resolveCloudProviderList(
      {
        ...allKeysSettings,
        aiProvider: 'anthropic',
        anthropicApiKey: '',
      },
      { agentOverride: 'anthropic_cloud' }
    )
    expect(result.providers).not.toContain('anthropic')
    expect(result.anthropicUnavailableReason).toBe('anthropic_not_configured')
    const lines = formatCloudProviderSelectionLogLines(result)
    expect(lines.some((l) => l.includes('anthropicUnavailable=anthropic_not_configured'))).toBe(
      true
    )
  })
})

describe('getAnthropicCloudExclusionReason', () => {
  it('returns anthropic_provider_disabled when cloud is off', () => {
    expect(
      getAnthropicCloudExclusionReason({
        ...DEFAULT_SETTINGS,
        cloudBoostDisabled: true,
        anthropicApiKey: 'sk-ant',
      })
    ).toBe('anthropic_provider_disabled')
  })

  it('returns anthropic_model_missing when model cannot be resolved', () => {
    expect(
      getAnthropicCloudExclusionReason({
        ...DEFAULT_SETTINGS,
        anthropicApiKey: 'sk-ant',
        anthropicModel: '',
        anthropicCustomModelId: '',
      })
    ).toBe('anthropic_model_missing')
  })
})

describe('listConfiguredCloudProviderIds', () => {
  it('lists gemini and anthropic by key only', () => {
    const ids = listConfiguredCloudProviderIds({
      ...DEFAULT_SETTINGS,
      geminiApiKey: 'g',
      anthropicApiKey: 'a',
      aiProvider: 'groq',
    })
    expect(ids).toEqual(['gemini', 'anthropic'])
  })
})
