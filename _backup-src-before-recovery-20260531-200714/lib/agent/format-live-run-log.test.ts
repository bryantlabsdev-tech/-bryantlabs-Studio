import { describe, expect, it } from 'vitest'
import type { ComposerToolStep } from '@/types/tool-loop'
import {
  DEFAULT_LIVE_RUN_LOG_FILTERS,
  filterLiveRunToolSteps,
} from '@/lib/agent/format-live-run-log'

function step(partial: Partial<ComposerToolStep> & Pick<ComposerToolStep, 'id' | 'summary'>): ComposerToolStep {
  return {
    ts: 1,
    tool: 'read_file',
    status: 'success',
    ...partial,
  }
}

describe('filterLiveRunToolSteps', () => {
  const steps: ComposerToolStep[] = [
    step({ id: '1', summary: 'decide', stepKind: 'decision', tool: 'read_file' }),
    step({ id: '2', summary: 'edit', tool: 'edit_file', filePath: 'src/App.tsx' }),
    step({ id: '3', summary: 'build', tool: 'run_terminal', command: 'npm run build' }),
    step({ id: '4', summary: 'failed', status: 'failed', tool: 'edit_file' }),
  ]

  it('shows all by default', () => {
    expect(filterLiveRunToolSteps(steps, DEFAULT_LIVE_RUN_LOG_FILTERS)).toHaveLength(4)
  })

  it('filters to errors only', () => {
    expect(
      filterLiveRunToolSteps(steps, { ...DEFAULT_LIVE_RUN_LOG_FILTERS, errorsOnly: true })
    ).toHaveLength(1)
  })

  it('hides commands when toggled off', () => {
    const filtered = filterLiveRunToolSteps(steps, {
      ...DEFAULT_LIVE_RUN_LOG_FILTERS,
      showCommands: false,
    })
    expect(filtered.some((s) => s.id === '3')).toBe(false)
    expect(filtered.some((s) => s.id === '2')).toBe(true)
  })
})
