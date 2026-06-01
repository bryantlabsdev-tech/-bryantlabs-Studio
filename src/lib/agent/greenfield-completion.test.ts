import { describe, expect, it } from 'vitest'
import { buildDeterministicGreenfieldAppShell } from '@/lib/agent/app-tsx-single-file-recovery'
import {
  evaluateGreenfieldCompletion,
  formatGreenfieldCompletionLog,
  APP_INTEGRATION_REQUIRED_REASON,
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

  it('marks complete when all applied (App-only)', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: ['src/App.tsx', 'src/index.css'],
      appliedPaths: ['src/App.tsx', 'src/index.css'],
      appEntryContent: `export default function App() { return <main>Dashboard</main> }`,
    })
    expect(r.complete).toBe(true)
  })

  it('marks complete when bundle applies 6/6 planned files with wired App', () => {
    const planned = [
      'src/App.tsx',
      'src/index.css',
      'src/lib/storage.ts',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
      'src/components/Dashboard.tsx',
    ]
    const app = `import EntryForm from './components/EntryForm'
import SummaryPanel from './components/SummaryPanel'
import Dashboard from './components/Dashboard'
export default function App() {
  return (<div><SummaryPanel /><EntryForm /><Dashboard /></div>)
}`
    const r = evaluateGreenfieldCompletion({
      plannedPaths: planned,
      appliedPaths: [...planned],
      appEntryContent: app,
    })
    expect(r.complete).toBe(true)
    expect(r.appliedPaths.length).toBe(6)
    expect(r.missingPaths).toHaveLength(0)
  })

  it('fails multi-file greenfield when App remains expense tracker shell', () => {
    const planned = [
      'src/types/index.ts',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
      'src/App.tsx',
      'src/index.css',
    ]
    const shell = buildDeterministicGreenfieldAppShell(
      'Build an expense tracker from scratch'
    )
    const r = evaluateGreenfieldCompletion({
      plannedPaths: planned,
      appliedPaths: planned,
      appEntryContent: shell,
    })
    expect(r.complete).toBe(false)
    expect(r.appIntegrationRequired).toBe(true)
    expect(
      r.failed.find((f) => f.path === 'src/App.tsx')?.reason
    ).toBe(APP_INTEGRATION_REQUIRED_REASON)
    expect(formatGreenfieldCompletionLog(r)).toContain('appIntegration=required')
  })
})
