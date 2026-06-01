import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  applyAgentProviderOverride,
  applyResolvedProviderLock,
} from '@/lib/agent/agent-ai'
import { resolveCloudProviderList } from '@/lib/ai/cloud-provider-selection'

describe('applyResolvedProviderLock', () => {
  it('locks cloud fallback to gemini and ignores anthropic UI override', () => {
    const locked = applyResolvedProviderLock({
      resolvedProvider: 'gemini',
      requestKind: 'patch',
    })
    const withUiOverride = applyAgentProviderOverride(locked, 'anthropic_cloud')
    expect(withUiOverride.preferredCloud).toBe('gemini')
    expect(withUiOverride.forceCloud).toBe(true)
    expect(withUiOverride.forceLocal).toBe(false)
    expect(withUiOverride.useAutoRouting).toBe(false)
  })

  it('locks ollama for local bundle fetch', () => {
    const locked = applyResolvedProviderLock({
      resolvedProvider: 'ollama',
      requestKind: 'patch',
    })
    expect(locked.forceLocal).toBe(true)
    expect(locked.forceCloud).toBe(false)
    expect(locked.preferredCloud).toBeUndefined()
  })

  it('applyAgentProviderOverride skips UI override when resolvedProvider is set', () => {
    const locked = applyAgentProviderOverride(
      { resolvedProvider: 'groq', requestKind: 'patch' },
      'anthropic_cloud'
    )
    expect(locked.preferredCloud).toBe('groq')
  })
})

describe('agent provider lock integration', () => {
  it('locked settings produce single-provider cloud list', () => {
    const list = resolveCloudProviderList(
      {
        ...DEFAULT_SETTINGS,
        providerLockEnabled: true,
        groqApiKey: 'gq',
        geminiApiKey: 'gm',
        anthropicApiKey: 'ant',
      },
      { agentOverride: 'groq_cloud' }
    )
    expect(list.providers).toEqual(['groq'])
  })
})
