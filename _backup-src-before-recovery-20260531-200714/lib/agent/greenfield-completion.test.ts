import { describe, expect, it } from 'vitest'
import {
  evaluateGreenfieldCompletion,
  formatGreenfieldCompletionLog,
} from '@/lib/agent/greenfield-completion'

describe('greenfield completion', () => {
  it('requires all planned paths', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: ['src/App.tsx', 'src/index.css'],
      appliedPaths: ['src/App.tsx'],
    })
    expect(r.complete).toBe(false)
    expect(r.missingPaths).toContain('src/index.css')
    expect(formatGreenfieldCompletionLog(r)).toContain('incomplete')
  })

  it('marks complete when all applied', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: ['src/App.tsx', 'src/index.css'],
      appliedPaths: ['src/App.tsx', 'src/index.css'],
    })
    expect(r.complete).toBe(true)
  })

  it('marks complete when bundle applies 6/6 planned files', () => {
    const planned = [
      'src/App.tsx',
      'src/index.css',
      'src/lib/storage.ts',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
      'src/components/Dashboard.tsx',
    ]
    const r = evaluateGreenfieldCompletion({
      plannedPaths: planned,
      appliedPaths: [...planned],
    })
    expect(r.complete).toBe(true)
    expect(r.appliedPaths.length).toBe(6)
    expect(r.missingPaths).toHaveLength(0)
  })
})
