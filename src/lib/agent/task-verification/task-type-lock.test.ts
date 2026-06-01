import { describe, expect, it } from 'vitest'
import { buildUiFixRepairPrompt } from '@/lib/agent/calculator-ui-contract'
import {
  classifyAppBuildTask,
  verifyImplementationCompleteness,
} from '@/lib/agent/implementation-verify'
import {
  detectVerifierProfile,
  extractTaskRequirements,
} from '@/lib/agent/task-verification/requirements'
import {
  resolveLockedTaskType,
  resolveSelectedVerifier,
  scoreTaskTypeSignals,
  selectedVerifierLogLine,
} from '@/lib/agent/task-verification/task-type-lock'

const CALC_APP = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div className="calc-shell">
      <div className="calc-display">{display}</div>
      <div className="calc-grid">
        <button type="button" className="calc-btn" onClick={() => setDisplay('1')}>1</button>
        <button type="button" className="calc-btn" aria-label="Delete" onClick={() => setDisplay('0')}>⌫</button>
      </div>
    </div>
  )
}
`

describe('task-type-lock', () => {
  it('locks calculator when objective mentions calculator', () => {
    expect(resolveLockedTaskType('Build a calculator app with keypad')).toBe('calculator')
    expect(resolveSelectedVerifier('Build a calculator app with keypad')).toBe('calculator_upgrade')
    expect(selectedVerifierLogLine('calculator_upgrade')).toBe(
      'selectedVerifier=calculator_upgrade'
    )
  })

  it('locks counter for simple counter app from scratch', () => {
    const objective = 'Create a simple counter app from scratch'
    expect(resolveLockedTaskType(objective)).toBe('counter')
    expect(resolveSelectedVerifier(objective)).toBe('counter_basic')
    expect(scoreTaskTypeSignals(objective).counter).toBeGreaterThan(0)
    expect(scoreTaskTypeSignals(objective).calculator).toBe(0)
    const reqs = extractTaskRequirements(objective, 'counter_basic')
    expect(reqs.some((r) => r.id === 'counter_increment')).toBe(true)
    expect(reqs.some((r) => r.id === 'add_delete_button')).toBe(false)
  })

  it('calculator prompt never triggers notes validation', () => {
    const objective =
      'Build a calculator app with add and delete buttons for keypad and clear'
    expect(classifyAppBuildTask(objective)).toBe('calculator')
    expect(detectVerifierProfile(objective)).toBe('calculator_upgrade')

    const result = verifyImplementationCompleteness({
      content: CALC_APP,
      objective,
      path: 'src/App.tsx',
    })
    expect(result.issues.some((i) => i.message.includes('notes list'))).toBe(false)
  })

  it('calculator UI-fix retry objective stays on calculator verifier', () => {
    const uiFix = buildUiFixRepairPrompt('Build a calculator app with keypad', {
      checks: [],
      missingRequired: ['Keypad in CSS grid'],
    })
    expect(resolveLockedTaskType(uiFix)).toBe('calculator')
    expect(detectVerifierProfile(uiFix)).toBe('calculator_upgrade')
    const impl = verifyImplementationCompleteness({
      content: CALC_APP,
      objective: uiFix,
      path: 'src/App.tsx',
    })
    expect(impl.issues.some((i) => i.message.includes('notes list'))).toBe(false)
  })

  it('notes prompt still triggers notes validation', () => {
    const objective = 'create a notes app with add and delete'
    expect(resolveLockedTaskType(objective)).toBe('notes')
    expect(classifyAppBuildTask(objective)).toBe('notes')

    const result = verifyImplementationCompleteness({
      content: `export default function App() { return <div /> }`,
      objective,
      path: 'src/App.tsx',
    })
    expect(result.issues.some((i) => i.message.includes('notes list'))).toBe(true)
  })

  it('mixed ambiguous prompt picks strongest non-calculator signal', () => {
    const scores = scoreTaskTypeSignals('build a notes app with add, delete, and list features')
    expect(scores.notes).toBeGreaterThan(scores.counter)
    expect(resolveLockedTaskType('build a notes app with add, delete, and list features')).toBe(
      'notes'
    )
  })

  it('mixed prompt with calculator word always locks calculator', () => {
    expect(
      resolveLockedTaskType('build a calculator app that also shows release notes in a list')
    ).toBe('calculator')
    expect(
      detectVerifierProfile('build a calculator app that also shows release notes in a list')
    ).toBe('calculator_upgrade')
    const reqs = extractTaskRequirements(
      'build a calculator app that also shows release notes in a list',
      'calculator_upgrade'
    )
    expect(reqs.some((r) => r.id.startsWith('preview_calc_'))).toBe(true)
  })
})
