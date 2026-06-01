import { describe, expect, it } from 'vitest'
import { OLLAMA_NOT_RUNNING_CODE } from '@/lib/agent/provider-failure-classification'
import {
  formatGreenfieldGenerationFailure,
  suggestedFixForGenerationReason,
} from '@/lib/agent/generation-failure'

describe('generation failure reporting', () => {
  it('includes no template fallback message', () => {
    const msg = formatGreenfieldGenerationFailure({
      plannedPaths: ['src/App.tsx'],
      appliedPaths: [],
      failed: [{ path: 'src/App.tsx', reason: 'local_generation_timeout', provider: 'ollama' }],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
    })
    expect(msg).toContain('no template fallback')
    expect(msg).toContain('src/App.tsx')
    expect(msg).toContain('ollama')
  })

  it('suggests fixes for timeout', () => {
    expect(suggestedFixForGenerationReason('local_generation_timeout')).toMatch(/Ollama/i)
  })

  it('reports ollama_not_running with serve fix', () => {
    const msg = formatGreenfieldGenerationFailure({
      plannedPaths: ['src/App.tsx'],
      appliedPaths: [],
      failed: [{ path: 'src/App.tsx', reason: OLLAMA_NOT_RUNNING_CODE, provider: 'ollama' }],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
    })
    expect(msg).toContain('reason=ollama_not_running')
    expect(msg).toContain('provider=ollama')
    expect(msg).toMatch(/ollama serve/i)
  })
})
