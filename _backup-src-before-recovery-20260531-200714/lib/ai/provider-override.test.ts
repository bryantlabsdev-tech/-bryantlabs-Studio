import { describe, expect, it } from 'vitest'
import {
  activeProviderStatusBadgeLabel,
  PROVIDER_OVERRIDE_LABELS,
  providerOverrideBadgeLabel,
} from '@/lib/ai/provider-override'

describe('provider-override', () => {
  it('includes Anthropic in provider selector labels and badge', () => {
    expect(PROVIDER_OVERRIDE_LABELS.anthropic_cloud).toBe('Anthropic Claude')
    expect(providerOverrideBadgeLabel('anthropic_cloud', 'anthropic', 'claude-sonnet-4-20250514')).toBe(
      'CLAUDE'
    )
    expect(
      activeProviderStatusBadgeLabel({
        activeProvider: 'ollama',
        generating: true,
        selectedOverride: 'anthropic_cloud',
      })
    ).toBe('Ollama generating')
  })
})
