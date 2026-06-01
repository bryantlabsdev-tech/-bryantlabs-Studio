import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  formatProviderFailedLog,
  formatProviderParsedLog,
  formatProviderResponseReceivedLog,
  formatProviderSelectedLog,
} from '@/lib/agent/provider-manager'
import { BUNDLE_PARSE_NO_FILES } from '@/lib/agent/multi-file-bundle-parse'

describe('bundle parse failover logging', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses providerResponseReceived and providerParsed=false on parse failure', () => {
    expect(formatProviderResponseReceivedLog('anthropic')).toBe(
      'providerResponseReceived=anthropic true'
    )
    expect(formatProviderParsedLog(false)).toBe('providerParsed=false')
    expect(
      formatProviderFailedLog('anthropic', BUNDLE_PARSE_NO_FILES, 'gemini')
    ).toBe(
      'providerFailed=anthropic reason=bundle_parse_no_files providerFallback=gemini'
    )
    expect(formatProviderSelectedLog('gemini', ['groq'], 'fallback_from_anthropic')).toBe(
      'providerSelected=gemini providerFallback=groq reason=fallback_from_anthropic'
    )
  })
})

describe('cloud provider order with anthropic key', () => {
  it('lists anthropic first when override selects Claude', async () => {
    const { resolveCloudProviderList } = await import('@/lib/ai/cloud-provider-selection')
    const result = resolveCloudProviderList(
      {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'g',
        groqApiKey: 'q',
        anthropicApiKey: 'sk-ant',
        openrouterApiKey: 'o',
        aiProvider: 'groq',
      },
      { agentOverride: 'anthropic_cloud' }
    )
    expect(result.providers[0]).toBe('anthropic')
  })
})
