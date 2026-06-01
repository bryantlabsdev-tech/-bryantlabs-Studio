import { describe, expect, it } from 'vitest'
import { EditRetryTracker } from '@/lib/agent/edit-recovery'

describe('EditRetryTracker strategy', () => {
  it('never downgrades locked strategy mid-run', () => {
    const t = new EditRetryTracker()
    t.lockStrategy('src/App.tsx', 'full_regeneration', 'test')
    t.lockStrategy('src/App.tsx', 'surgical_replace', 'should ignore')
    expect(t.getCurrentStrategy('src/App.tsx')).toBe('full_regeneration')
  })

  it('escalates broad rebuild to full_regeneration after one jsx failure', () => {
    const t = new EditRetryTracker()
    const objective = 'Turn this into a real calculator app'
    t.recordJsxValidationFailure('src/App.tsx', [
      { code: 'jsx_unbalanced', message: 'unbalanced' },
    ])
    const strategy = t.resolveEffectiveStrategy('src/App.tsx', objective, {})
    expect(strategy).toBe('full_regeneration')
    expect(t.requiresFullRegenerationExecution('src/App.tsx', objective)).toBe(true)
  })

  it('escalates after validation failure on broad task', () => {
    const t = new EditRetryTracker()
    const objective = 'Rebuild the UI as a calculator'
    t.lockStrategy('src/App.tsx', 'surgical_replace', 'first')
    const next = t.escalateAfterFailure('src/App.tsx', objective, [
      { code: 'tsx_parse_error', message: 'parse error' },
    ])
    expect(next).toBe('full_regeneration')
  })

  it('escalates when App.tsx has inline style object', () => {
    const t = new EditRetryTracker()
    const objective = 'Build a simple counter app'
    t.snapshotBeforeEdit(
      'src/App.tsx',
      `export default function App() {
  return <div style={{ padding: 16, color: 'red' }}>count</div>
}`
    )
    const strategy = t.resolveEffectiveStrategy('src/App.tsx', objective, {})
    expect(strategy).toBe('full_regeneration')
    expect(t.requiresFullRegenerationExecution('src/App.tsx', objective)).toBe(true)
  })
})
