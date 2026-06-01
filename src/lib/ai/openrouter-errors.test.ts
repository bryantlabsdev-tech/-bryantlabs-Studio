import { describe, expect, it } from 'vitest'
import { AIError } from '@/lib/ai/errors'
import {
  isOpenRouterModelUnavailableError,
  isOpenRouterNoEndpointsMessage,
  OPENROUTER_MODEL_UNAVAILABLE_MESSAGE,
  OpenRouterModelUnavailableError,
} from '@/lib/ai/openrouter-errors'
import {
  DEFAULT_OPENROUTER_MODEL,
  migrateOpenRouterModelId,
} from '@/lib/ai/openrouter-settings'

describe('openrouter-errors', () => {
  it('detects no endpoints message', () => {
    expect(isOpenRouterNoEndpointsMessage('No endpoints found for deepseek/x')).toBe(true)
    expect(isOpenRouterNoEndpointsMessage('Rate limited')).toBe(false)
  })

  it('identifies model unavailable errors', () => {
    expect(
      isOpenRouterModelUnavailableError(new OpenRouterModelUnavailableError())
    ).toBe(true)
    expect(
      isOpenRouterModelUnavailableError(
        new AIError(OPENROUTER_MODEL_UNAVAILABLE_MESSAGE, 'OPENROUTER_MODEL_UNAVAILABLE')
      )
    ).toBe(true)
  })
})

describe('migrateOpenRouterModelId', () => {
  it('migrates retired default to v4 flash', () => {
    expect(migrateOpenRouterModelId('deepseek/deepseek-chat-v3-0324:free')).toBe(
      DEFAULT_OPENROUTER_MODEL
    )
    expect(migrateOpenRouterModelId('qwen/qwen3-32b:free')).toBe('qwen/qwen3-32b:free')
  })
})
