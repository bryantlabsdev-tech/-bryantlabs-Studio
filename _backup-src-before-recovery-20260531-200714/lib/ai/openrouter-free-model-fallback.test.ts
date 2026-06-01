import { describe, expect, it } from 'vitest'
import {
  getNextOpenRouterFreeModel,
  OPENROUTER_FREE_MODEL_FALLBACK_ORDER,
} from '@/lib/ai/openrouter-free-model-fallback'

describe('openrouter-free-model-fallback', () => {
  it('walks fallback order', () => {
    const first = OPENROUTER_FREE_MODEL_FALLBACK_ORDER[0]!
    const second = getNextOpenRouterFreeModel(first)
    expect(second).toBe(OPENROUTER_FREE_MODEL_FALLBACK_ORDER[1])
    expect(getNextOpenRouterFreeModel(OPENROUTER_FREE_MODEL_FALLBACK_ORDER[3]!)).toBeNull()
  })
})
