import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  formatCloudProviderSelectionLogLines,
  listCloudProviders,
  resolveCloudProviderList,
} from '@/lib/agent/broad-ui-direct-generation'

describe('broad-ui-direct-generation cloud provider exports', () => {
  it('re-exports formatCloudProviderSelectionLogLines and resolveCloudProviderList', () => {
    expect(typeof formatCloudProviderSelectionLogLines).toBe('function')
    expect(typeof resolveCloudProviderList).toBe('function')
    expect(typeof listCloudProviders).toBe('function')
  })

  it('formatCloudProviderSelectionLogLines returns provider selection lines', () => {
    const result = resolveCloudProviderList({
      ...DEFAULT_SETTINGS,
      cloudBoostDisabled: false,
      aiProvider: 'anthropic',
      geminiApiKey: 'g',
      groqApiKey: 'q',
      anthropicApiKey: 'sk-ant',
      openrouterApiKey: 'o',
    })
    const lines = formatCloudProviderSelectionLogLines(result)
    expect(lines).toContain('selectedProviderNormalized=anthropic')
    expect(lines.some((l) => l.startsWith('cloudProviders='))).toBe(true)
    expect(lines).not.toContain('providerSelected=')
  })
})
