import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { maskGeminiApiKey, redactSettingsForExport } from '@/lib/ai/settings'
import { maskOpenRouterApiKey } from '@/lib/ai/openrouter-settings'

describe('Gemini settings safety', () => {
  it('masks API key for display', () => {
    expect(maskGeminiApiKey('AIzaSyABCDEFGHIJKLMNOP')).toMatch(/^AIza•+MNOP$/)
    expect(maskGeminiApiKey('')).toBe('')
  })

  it('redacts key on export', () => {
    const redacted = redactSettingsForExport({
      ...DEFAULT_SETTINGS,
      geminiApiKey: 'secret-key-12345',
      openrouterApiKey: 'sk-or-secret',
      groqApiKey: 'gsk-secret',
      anthropicApiKey: 'sk-ant-secret',
    })
    expect(redacted.geminiApiKey).toBe('[REDACTED]')
    expect(redacted.openrouterApiKey).toBe('[REDACTED]')
    expect(redacted.groqApiKey).toBe('[REDACTED]')
    expect(redacted.anthropicApiKey).toBe('[REDACTED]')
  })

  it('masks OpenRouter API key for display', () => {
    expect(maskOpenRouterApiKey('sk-or-abcdefghijklmnop')).toMatch(/^sk-o•+mnop$/)
  })
})
