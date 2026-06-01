import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx, buildCalculatorIndexCss } from '@/lib/agent/fallback-templates/calculator'
import { extractTaskRequirements } from '@/lib/agent/task-verification/requirements'
import { verifyTaskOutcome, taskStatusToRunStatus } from '@/lib/agent/task-verification'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import {
  plainRowCalculatorLayoutMetrics,
  templateCalculatorLayoutMetrics,
} from '@/lib/agent/task-verification/preview-dom-calculator'

const OLD_CALCULATOR_APP = `import { useState } from 'react'
export default function App() {
  const [num1, setNum1] = useState('')
  const [num2, setNum2] = useState('')
  function handleAddition() { /* ... */ }
  function handleSubtraction() { /* ... */ }
  return (
    <div>
      <input placeholder="Enter first number" value={num1} onChange={(e) => setNum1(e.target.value)} />
      <input placeholder="Enter second number" value={num2} onChange={(e) => setNum2(e.target.value)} />
      <button onClick={handleAddition}>+</button>
      <button onClick={handleSubtraction}>-</button>
    </div>
  )
}
`

const OBJECTIVE =
  'Upgrade the calculator into a polished modern real calculator with keyboard support'

const PREVIEW_OLD_TWO_INPUT: PreviewDomSnapshot = {
  ok: true,
  visibleText: [],
  buttons: [
    { text: '+', ariaLabel: 'Add' },
    { text: '-', ariaLabel: 'Subtract' },
  ],
  inputs: [
    { placeholder: 'Enter first number' },
    { placeholder: 'Enter second number' },
  ],
  classCounts: {},
}

const makeDigitButton = (d: string) => ({ text: d, ariaLabel: d })
const PREVIEW_KEYPAD_CALCULATOR: PreviewDomSnapshot = {
  ok: true,
  visibleText: ['0'],
  buttons: [
    ...['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map(makeDigitButton),
    { text: '+', ariaLabel: '+' },
    { text: '-', ariaLabel: '-' },
    { text: '×', ariaLabel: '×' },
    { text: '÷', ariaLabel: '÷' },
    { text: 'C', ariaLabel: 'Clear' },
    { text: 'DEL', ariaLabel: 'Delete' },
    { text: '=', ariaLabel: 'Equals' },
  ],
  inputs: [],
  classCounts: {
    'calc-root': 1,
    'calc-shell': 1,
    'calc-grid': 1,
    'calc-display': 1,
  },
  layout: templateCalculatorLayoutMetrics(),
}

/** Buttons present but unstyled single row — must not pass as Success. */
const PREVIEW_PLAIN_ROW_KEYPAD: PreviewDomSnapshot = {
  ok: true,
  visibleText: ['0'],
  buttons: PREVIEW_KEYPAD_CALCULATOR.buttons,
  inputs: [],
  classCounts: {},
  layout: plainRowCalculatorLayoutMetrics(),
}

function technicalOk() {
  return {
    patchesApplied: true,
    buildPassed: true,
    previewRunning: true,
    diagnosticsClear: true,
  }
}

describe('calculator outcome verification', () => {
  const requirements = extractTaskRequirements(OBJECTIVE, 'calculator_upgrade')

  it('fails old two-input calculator (case 1)', () => {
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: { 'src/App.tsx': OLD_CALCULATOR_APP },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: PREVIEW_OLD_TWO_INPUT,
    })

    expect(result.taskStatus).toBe('failed_verification')
    const removeOld = result.checks.find((c) => c.id === 'remove_old_two_input_form')
    const keypad = result.checks.find((c) => c.id === 'add_real_keypad')
    expect(removeOld?.passed).toBe(false)
    expect(keypad?.passed).toBe(false)
    expect(taskStatusToRunStatus(result.taskStatus).status).not.toBe('completed')
  })

  it('passes built-in keypad calculator template (case 2)', () => {
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx', 'src/index.css'],
      fileContents: {
        'src/App.tsx': buildCalculatorAppTsx(),
        'src/index.css': buildCalculatorIndexCss(),
      },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: PREVIEW_KEYPAD_CALCULATOR,
    })

    expect(result.taskStatus).toBe('requirements_met')
    expect(result.checks.filter((c) => c.required && !c.passed)).toHaveLength(0)
    expect(taskStatusToRunStatus(result.taskStatus).status).toBe('completed')
  })

  it('partial when source passes but DOM unavailable while preview running (case 3b)', () => {
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx', 'src/index.css'],
      fileContents: {
        'src/App.tsx': buildCalculatorAppTsx(),
        'src/index.css': buildCalculatorIndexCss(),
      },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
    })

    expect(result.taskStatus).toBe('partially_met')
    expect(taskStatusToRunStatus(result.taskStatus).status).toBe('completed_partial')
  })

  it('fails plain row of tiny buttons despite digit count (false positive guard)', () => {
    const appWithKeypad = `export default function App() {
  return (
    <div>
      ${['0','1','2','3','4','5','6','7','8','9'].map((d) => `<button>${d}</button>`).join('')}
      <button>+</button><button>-</button><button>=</button>
    </div>
  )
}`
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: { 'src/App.tsx': appWithKeypad, 'src/index.css': 'body { margin: 0; }' },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: PREVIEW_PLAIN_ROW_KEYPAD,
    })

    expect(result.taskStatus).toBe('needs_ui_fix')
    expect(taskStatusToRunStatus(result.taskStatus).ok).toBe(false)
    const gridCheck = result.checks.find((c) => c.id === 'preview_calc_css_grid')
    expect(gridCheck?.passed).toBe(false)
    expect(result.missingRequired.length).toBeGreaterThan(0)
  })

  it('never marks completed when build passes but old UI remains (case 3)', () => {
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: { 'src/App.tsx': OLD_CALCULATOR_APP },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: PREVIEW_OLD_TWO_INPUT,
    })

    const mapped = taskStatusToRunStatus(result.taskStatus)
    expect(mapped.status).not.toBe('completed')
    expect(['completed_partial', 'verification_failed']).toContain(mapped.status)
    expect(mapped.ok).toBe(false)
  })
})
