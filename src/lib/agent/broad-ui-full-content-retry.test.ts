import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  BroadUiModelStallError,
  buildBroadUiFullContentStrictRetryPrompt,
  completeChatWithBroadUiStallGuard,
} from '@/lib/agent/broad-ui-full-content-retry'
import { validateEditFileForm, editFileValidationRetryMessage } from '@/lib/agent/tool-loop/edit-file-args'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'

const APP_PATH = 'src/App.tsx'
const SIMPLE_VITE_APP = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return <div><button>count</button></div>
}
`
const CALC_OBJECTIVE =
  'Build a calculator app with keypad — replace the placeholder app with production UI'

describe('buildBroadUiFullContentStrictRetryPrompt', () => {
  it('does not mention Form A or find/replace examples', () => {
    const prompt = buildBroadUiFullContentStrictRetryPrompt({ path: APP_PATH })
    expect(prompt).not.toMatch(/form\s+A/i)
    expect(prompt).not.toContain('find+replace+summary')
    expect(prompt).not.toContain('Example A')
    expect(prompt).toContain('Do not use find')
    expect(prompt).toContain('export default function App()')
    expect(prompt).toContain('broadUiRebuildPromptUsed=true')
    expect(prompt).toContain('ENTIRE_VALID_APP_TSX_FILE')
  })

  it('stall attempt adds stricter wording', () => {
    const prompt = buildBroadUiFullContentStrictRetryPrompt({
      path: APP_PATH,
      stallAttempt: 1,
    })
    expect(prompt).toContain('stalled')
    expect(prompt).toContain('fullContent JSON only')
  })
})

describe('validateEditFileForm broad UI', () => {
  it('returns strict fullContent prompt when args are empty', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const result = validateEditFileForm(
      { path: APP_PATH, summary: 'missing body' },
      { fileEditPolicy: policy }
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).not.toMatch(/form\s+A/i)
      expect(result.message).toContain('fullContent')
      expect(result.message).toContain('rejectedForms=findReplace')
    }
  })

  it('editFileValidationRetryMessage replaces generic schema text', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const generic =
      'edit_file on "src/App.tsx" requires form A (find+replace+summary) or form B (fullContent+summary). Example A: …'
    const retry = editFileValidationRetryMessage(generic, undefined, policy, APP_PATH)
    expect(retry).not.toMatch(/form\s+A/i)
    expect(retry).not.toContain('Example A')
    expect(retry).toContain('broadUiRebuildPromptUsed=true')
  })
})

describe('completeChatWithBroadUiStallGuard', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('throws BroadUiModelStallError after timeout', async () => {
    vi.useFakeTimers()
    const pending = completeChatWithBroadUiStallGuard(
      () => new Promise<string>(() => {}),
      60_000
    )
    vi.advanceTimersByTime(60_001)
    await expect(pending).rejects.toBeInstanceOf(BroadUiModelStallError)
  })
})
