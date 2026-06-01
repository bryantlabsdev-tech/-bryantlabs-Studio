import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { ensureCloudContextConsent } from '@/lib/ai/cloud-consent'

describe('cloud-consent anthropic', () => {
  it('uses Anthropic consent message and honors cloud disable', async () => {
    const confirm = vi.fn().mockResolvedValue(true)
    const settings = {
      ...DEFAULT_SETTINGS,
      aiProvider: 'anthropic' as const,
      anthropicApiKey: 'sk-ant-test',
      cloudBoostDisabled: false,
      cloudContextConsentAt: null,
    }
    const result = await ensureCloudContextConsent(
      settings,
      [{ content: 'Conversation: src/App.tsx full file context here' }],
      confirm,
      'anthropic'
    )
    expect(result.ok).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(String(confirm.mock.calls[0]?.[0])).toContain(
      'This request may send repo context to Anthropic Claude. Continue?'
    )
  })
})
