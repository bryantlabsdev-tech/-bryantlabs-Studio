import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ProjectProfile } from '@/types'
import type { StreamOptions } from '@/lib/ai/types'
import {
  formatBroadUiProviderSelectionLocalOnlyLog,
  formatBroadUiSkippingCloudGenerationLog,
} from '@/lib/agent/greenfield-run-policy'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/tool-loop/execute-tool', () => ({
  executeAgentTool: vi.fn(),
}))

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import { runBroadUiDirectFileGeneration } from '@/lib/agent/broad-ui-direct-generation'

const COUNTER_CONTROLS = 'src/components/CounterControls.tsx'
const VALID_CONTROLS = `export function CounterControls() {
  return <div className="counter-controls"><button>+</button></div>
}
`

function isCloudDirectRequest(options?: StreamOptions): boolean {
  return options?.forceCloud === true
}

describe('forceLocalGeneration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(completeChatForAgent).mockResolvedValue(VALID_CONTROLS)
    vi.mocked(executeAgentTool).mockResolvedValue({
      ok: true,
      output: 'applied',
      patch: { path: COUNTER_CONTROLS, hunks: [] },
      applied: true,
    })
  })

  it('skips cloud and uses Ollama for greenfield broad UI', async () => {
    const diagnostics: string[] = []
    const project = { id: 'p1', name: 'T', createdAt: 0, updatedAt: 0 } as ProjectProfile

    const result = await runBroadUiDirectFileGeneration({
      project,
      settings: {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'test-key',
        forceLocalGeneration: true,
      },
      sessionId: 's1',
      objective: 'Build a counter app from scratch',
      scaffoldMode: true,
      allowedEditFiles: [COUNTER_CONTROLS],
      productBlueprintPaths: [COUNTER_CONTROLS],
      approvalMode: 'auto_safe',
      runCreatedFiles: new Set([COUNTER_CONTROLS]),
      allowDiskApply: true,
      onDiagnostic: (m) => diagnostics.push(m),
    })

    expect(diagnostics).toContain(formatBroadUiProviderSelectionLocalOnlyLog())
    expect(diagnostics).toContain(formatBroadUiSkippingCloudGenerationLog())
    expect(diagnostics.some((d) => d.includes('greenfield_cloud_first=true'))).toBe(false)
    expect(diagnostics.some((d) => d.includes('cloud_timeout_timer_started'))).toBe(false)
    expect(
      diagnostics.some(
        (d) =>
          d.includes(`start file=${COUNTER_CONTROLS}`) && d.includes('provider=ollama')
      )
    ).toBe(true)
    expect(
      diagnostics.some(
        (d) =>
          d.includes(`start file=${COUNTER_CONTROLS}`) && d.includes('provider=gemini')
      )
    ).toBe(false)

    const cloudCalls = vi.mocked(completeChatForAgent).mock.calls.filter((c) =>
      isCloudDirectRequest(c[2])
    )
    expect(cloudCalls.length).toBe(0)
    expect(result.appliedPaths).toContain(COUNTER_CONTROLS)
  })
})
