import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '@/types'
import { runFullRegenerationWithRecovery } from '@/lib/agent/full-regeneration/implementation-recovery'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'

vi.mock('@/lib/agent/full-regeneration/pipeline', () => ({
  runFullRegenerationPipeline: vi.fn(),
}))

const fakeSettings = { ollamaBaseUrl: 'http://localhost:11434', model: 'test' } as AppSettings

function failResult(message: string) {
  return {
    ok: false as const,
    fullContent: null,
    summary: '',
    parseMode: null,
    sanitizeSteps: [],
    repairs: [],
    repairAttempts: 0,
    usedGenericScaffold: false,
    validation: null,
    noOp: false,
    failureMessage: message,
  }
}

describe('implementation recovery', () => {
  beforeEach(() => {
    vi.mocked(runFullRegenerationPipeline).mockReset()
  })

  it('returns the final retry result when recovery exhausts', async () => {
    vi.mocked(runFullRegenerationPipeline)
      .mockResolvedValueOnce(failResult('base failed'))
      .mockResolvedValueOnce(failResult('groq retry failed'))
      .mockResolvedValueOnce(failResult('gemini retry failed'))
      .mockResolvedValueOnce(failResult('scoped retry failed'))

    const result = await runFullRegenerationWithRecovery({
      path: 'src/App.tsx',
      objective: 'build a dashboard',
      before: 'export default function App() { return <div /> }',
      settings: fakeSettings,
    })

    expect(result.ok).toBe(false)
    expect(result.failureMessage).toBe('scoped retry failed')
    expect(result.recoverySteps).toContain('recovery_exhausted')
  })
})
