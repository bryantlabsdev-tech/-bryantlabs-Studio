import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  DEFAULT_GROQ_MODEL,
  isGroqEnabled,
  maskGroqApiKey,
  resolveGroqModel,
} from '@/lib/ai/groq-settings'
import { redactSettingsForExport } from '@/lib/ai/settings'

describe('groq-settings', () => {
  const base = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'groq' as const,
    groqApiKey: 'gsk_test',
    cloudBoostDisabled: false,
  }

  it('enables when provider and key are set', () => {
    expect(isGroqEnabled(base)).toBe(true)
    expect(isGroqEnabled({ ...base, cloudBoostDisabled: true })).toBe(false)
  })

  it('defaults model to llama-3.3-70b-versatile', () => {
    expect(DEFAULT_GROQ_MODEL).toBe('llama-3.3-70b-versatile')
    expect(resolveGroqModel({ ...DEFAULT_SETTINGS, groqModel: '' })).toBe(
      DEFAULT_GROQ_MODEL
    )
  })

  it('masks and redacts API key', () => {
    expect(maskGroqApiKey('gsk_abcdefghijklmnop')).toMatch(/^gsk_•+mnop$/)
    const redacted = redactSettingsForExport({
      ...DEFAULT_SETTINGS,
      groqApiKey: 'secret',
    })
    expect(redacted.groqApiKey).toBe('[REDACTED]')
  })
})
