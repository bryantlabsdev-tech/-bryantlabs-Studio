import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  DEFAULT_ANTHROPIC_MODEL,
  hasAnthropicApiKey,
  maskAnthropicApiKey,
  resolveAnthropicEffectiveModel,
  resolveAnthropicModel,
  resolveAnthropicModelList,
  stripUnsupportedAnthropicParams,
  supportsAnthropicTemperature,
} from '@/lib/ai/anthropic-settings'

describe('anthropic-settings', () => {
  it('resolves default model and suggested list', () => {
    const model = resolveAnthropicModel(DEFAULT_SETTINGS)
    expect(model).toBe(DEFAULT_ANTHROPIC_MODEL)
    const list = resolveAnthropicModelList(DEFAULT_SETTINGS)
    expect(list).toContain(DEFAULT_ANTHROPIC_MODEL)
  })

  it('detects and masks anthropic key', () => {
    const settings = { ...DEFAULT_SETTINGS, anthropicApiKey: 'sk-ant-api03-abcdefghijklmnop' }
    expect(hasAnthropicApiKey(settings)).toBe(true)
    expect(maskAnthropicApiKey(settings.anthropicApiKey!)).toMatch(/^sk-a•+mnop$/)
  })

  it('prefers custom model id when present', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      anthropicModel: 'claude-3-7-sonnet-latest',
      anthropicCustomModelId: 'claude-opus-custom-id',
    }
    expect(resolveAnthropicModel(settings)).toBe('claude-opus-custom-id')
    expect(resolveAnthropicEffectiveModel(settings)).toBe('claude-opus-custom-id')
  })

  it('flags temperature support by model', () => {
    expect(supportsAnthropicTemperature('claude-sonnet-4-20250514')).toBe(false)
    expect(supportsAnthropicTemperature('claude-opus-4-7')).toBe(false)
    expect(supportsAnthropicTemperature('claude-3-7-sonnet-latest')).toBe(true)
  })

  it('strips temperature recursively for unsupported models', () => {
    const original = {
      model: 'claude-sonnet-4-20250514',
      temperature: 0.2,
      nested: { temperature: 0.5 },
      arr: [{ temperature: 0.8 }],
    }
    const result = stripUnsupportedAnthropicParams(original, 'claude-sonnet-4-20250514')
    expect(JSON.stringify(result.payload)).not.toContain('temperature')
    expect(result.strippedParams.length).toBeGreaterThan(0)
  })
})
