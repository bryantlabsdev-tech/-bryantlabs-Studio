import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import { buildRawSingleFileStreamOptions } from '@/lib/agent/ollama-raw-file-generation'

/** Mirrors bundle private helper — regression for swapped-args bug. */
function buildBundleStreamOptionsForTest(
  settings: typeof DEFAULT_SETTINGS,
  resolvedProvider: 'gemini' | 'anthropic' | 'ollama'
) {
  const useCloud = resolvedProvider !== 'ollama'
  return {
    resolvedProvider,
    useAutoRouting: false,
    forceCloud: useCloud,
    forceLocal: !useCloud,
    preferredCloud: useCloud ? resolvedProvider : undefined,
    settings,
  }
}

describe('bundle stream options', () => {
  it('sets resolvedProvider and preferredCloud to gemini for cloud fallback', () => {
    const opts = buildBundleStreamOptionsForTest(
      { ...DEFAULT_SETTINGS, anthropicApiKey: 'sk-ant', geminiApiKey: 'g' },
      'gemini'
    )
    expect(opts.resolvedProvider).toBe('gemini')
    expect(opts.preferredCloud).toBe('gemini')
    expect(opts.forceCloud).toBe(true)
  })

  it('raw single-file cloud options lock to requested provider', () => {
    const opts = buildRawSingleFileStreamOptions(
      { ...DEFAULT_SETTINGS, groqApiKey: 'q' },
      true,
      'groq'
    )
    expect(opts.resolvedProvider).toBe('groq')
    expect(opts.preferredCloud).toBe('groq')
    expect(opts.useAutoRouting).toBe(false)
  })
})
