import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import {
  attemptBroadUiFullContentRecovery,
  buildDirectCompletionUserPrompt,
  normalizeDirectCompletionRaw,
  shouldSkipBuildForBroadUiNoEdits,
} from '@/lib/agent/broad-ui-full-content-recovery'
import { validateEditFileForm } from '@/lib/agent/tool-loop/edit-file-args'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'

const APP_PATH = 'src/App.tsx'
const SIMPLE_VITE_APP = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return <div><button>count</button></div>
}
`

const VALID_APP = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div className="calc-shell">
      <output>{display}</output>
      <button type="button" onClick={() => setDisplay('1')}>1</button>
    </div>
  )
}
`

const CALC_OBJECTIVE =
  'Build a calculator app with keypad — replace placeholder app with production UI'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/read-before-edit-hydrate', () => ({
  loadPathContent: vi.fn(async () => SIMPLE_VITE_APP),
}))

vi.mock('@/lib/agent/tool-loop/execute-tool', () => ({
  executeAgentTool: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'

describe('buildDirectCompletionUserPrompt', () => {
  it('asks for raw App.tsx without JSON', () => {
    const p = buildDirectCompletionUserPrompt(APP_PATH, CALC_OBJECTIVE)
    expect(p).toContain('complete contents of src/App.tsx')
    expect(p).toContain('No JSON')
    expect(p).toContain('export default function App()')
  })
})

describe('validateEditFileForm broad UI retry', () => {
  it('empty args produce strict prompt without Form A', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const result = validateEditFileForm({ path: APP_PATH, summary: 'x' }, { fileEditPolicy: policy })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).not.toMatch(/form\s+A/i)
      expect(result.message).toContain('ENTIRE_VALID_APP_TSX_FILE')
    }
  })
})

describe('shouldSkipBuildForBroadUiNoEdits', () => {
  it('skips build when broad UI task has zero changed files', () => {
    expect(
      shouldSkipBuildForBroadUiNoEdits({
        objective: CALC_OBJECTIVE,
        changedFilesCount: 0,
      })
    ).toBe(true)
    expect(
      shouldSkipBuildForBroadUiNoEdits({
        objective: CALC_OBJECTIVE,
        changedFilesCount: 1,
      })
    ).toBe(false)
  })
})

describe('attemptBroadUiFullContentRecovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('applies valid App.tsx from direct completion', async () => {
    vi.mocked(completeChatForAgent).mockResolvedValue(VALID_APP)
    vi.mocked(executeAgentTool).mockResolvedValue({
      ok: true,
      output: 'applied',
      patch: {
        id: 'p1',
        path: APP_PATH,
        content: VALID_APP,
        summary: 'recovery',
        diffLines: [],
        confidence: { score: 90, reasons: ['test'] },
        kind: 'full_file',
        action: 'update',
        reason: 'recovery',
        uncertain: false,
      } as unknown as AgentPatch,
      applied: true,
    })

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await attemptBroadUiFullContentRecovery({
      project,
      settings: DEFAULT_SETTINGS,
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      paths: [APP_PATH],
      alreadyApplied: new Set(),
      fullContentStallCount: 2,
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
    })

    expect(result.ok).toBe(true)
    expect(result.appliedPaths).toContain(APP_PATH)
    expect(result.diagnostics.recoveryMode).toBe('directCompletion')
    expect(result.diagnostics.appliedFromRawCompletion).toBe(true)
    expect(result.diagnostics.fullContentStallCount).toBe(2)
    expect(executeAgentTool).toHaveBeenCalled()
  })

  it('returns failedNoEdits when direct completion yields nothing', async () => {
    vi.mocked(completeChatForAgent).mockResolvedValue('')

    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile
    const result = await attemptBroadUiFullContentRecovery({
      project,
      settings: { ...DEFAULT_SETTINGS, offlineMode: true },
      sessionId: 's1',
      objective: CALC_OBJECTIVE,
      paths: [APP_PATH],
      alreadyApplied: new Set(),
      fullContentStallCount: 2,
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set(),
      allowDiskApply: true,
    })

    expect(result.ok).toBe(false)
    expect(result.failedNoEdits).toBe(true)
    expect(result.diagnostics.appliedFromRawCompletion).toBe(false)
  })
})

describe('normalizeDirectCompletionRaw', () => {
  it('strips markdown fences from model output', () => {
    const raw = '```tsx\n' + VALID_APP + '\n```'
    expect(normalizeDirectCompletionRaw(APP_PATH, raw)).toContain('export default function App')
  })
})
