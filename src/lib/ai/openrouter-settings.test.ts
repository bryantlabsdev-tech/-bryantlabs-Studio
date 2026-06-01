import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  DEFAULT_OPENROUTER_MODEL,
  isOpenRouterEnabled,
  resolveOpenRouterModel,
  resolveOpenRouterModelList,
} from '@/lib/ai/openrouter-settings'

describe('openrouter-settings', () => {
  const base = {
    ...DEFAULT_SETTINGS,
    aiProvider: 'openrouter' as const,
    openrouterApiKey: 'sk-or-test',
    cloudBoostDisabled: false,
  }

  it('enables when provider and key are set', () => {
    expect(isOpenRouterEnabled(base)).toBe(true)
    expect(isOpenRouterEnabled({ ...base, cloudBoostDisabled: true })).toBe(false)
  })

  it('defaults to deepseek v4 flash free', () => {
    expect(DEFAULT_OPENROUTER_MODEL).toBe('deepseek/deepseek-v4-flash:free')
  })

  it('lists free models when toggle is on', () => {
    const models = resolveOpenRouterModelList({ ...base, openrouterFreeModelsOnly: true })
    expect(models.every((m) => m.endsWith(':free'))).toBe(true)
    expect(models[0]).toBe(DEFAULT_OPENROUTER_MODEL)
  })

  it('falls back to default free model when free-only and custom model is paid', () => {
    expect(
      resolveOpenRouterModel({
        ...base,
        openrouterFreeModelsOnly: true,
        openrouterModel: 'anthropic/claude-3.5-sonnet',
      })
    ).toMatch(/:free$/)
  })
})
