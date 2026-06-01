import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { AppSettings } from '@/types'
import {
  FULL_REGEN_SUCCESS_MESSAGE,
  formatFullRegenSuccessOutput,
  runJsxFullRewriteFlow,
} from '@/lib/agent/jsx-full-regeneration'
import { runFullRegenerationWithRecovery } from '@/lib/agent/full-regeneration/implementation-recovery'

vi.mock('@/lib/agent/full-regeneration/implementation-recovery', () => ({
  runFullRegenerationWithRecovery: vi.fn(),
}))

const PATH = 'src/App.tsx'

const VALID_TSX = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="app counter">
      <p className="count">{count}</p>
      <button type="button" onClick={() => setCount((c) => c + 1)}>Increment</button>
      <button type="button" onClick={() => setCount((c) => c - 1)}>Decrement</button>
      <button type="button" onClick={() => setCount(0)}>Reset</button>
    </div>
  )
}
`

const fakeSettings = { ollamaBaseUrl: 'http://localhost:11434', model: 'test' } as AppSettings

describe('jsx-full-regeneration messaging', () => {
  beforeEach(() => {
    vi.mocked(runFullRegenerationWithRecovery).mockReset()
  })

  it('formatFullRegenSuccessOutput uses recovery success wording', () => {
    const output = formatFullRegenSuccessOutput({
      paths: PATH,
      tsxParsePassed: true,
      verifyNote: 'Diagnostics: no blocking errors\nBuild: passed',
    })
    expect(output).toContain(FULL_REGEN_SUCCESS_MESSAGE)
    expect(output).not.toMatch(/JSX failures detected/i)
    expect(output).toContain('TSX parse passed')
    expect(output).toContain('Build: passed')
  })

  it(
    'successful full regen after recovery does not mention JSX failures',
    async () => {
    vi.mocked(runFullRegenerationWithRecovery).mockResolvedValue({
      ok: true,
      fullContent: VALID_TSX,
      summary: 'Counter UI',
      parseMode: 'json',
      sanitizeSteps: ['implementation_verify_ok'],
      repairs: [],
      repairAttempts: 1,
      usedGenericScaffold: false,
      validation: {
        ok: true,
        official: {
          ok: true,
          parser: 'typescript',
          diagnostics: [],
          summary: 'ok',
        },
      },
      noOp: false,
      recoverySteps: ['cloud_retry_groq_ok'],
    })

    const result = await runJsxFullRewriteFlow({
      projectId: 'proj-1',
      sessionId: 'sess-1',
      path: PATH,
      before: 'export default function App() { return <div>old</div> }',
      objective: 'change the counter button labels',
      settings: fakeSettings,
      autoApplyEdits: true,
      applyPatches: vi.fn(),
      loadFile: async () => '',
      postApplyVerify: async () => ({
        ok: true,
        output: 'Diagnostics: no blocking errors\nPreview updated: ready\nBuild: passed',
      }),
    })

    expect(result.ok).toBe(true)
    expect(result.output).toContain(FULL_REGEN_SUCCESS_MESSAGE)
    expect(result.output).not.toMatch(/JSX failures detected/i)
    expect(result.output).toContain('Build: passed')
    },
    20_000
  )
})
