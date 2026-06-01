import { describe, expect, it } from 'vitest'
import { buildUiFixRepairPrompt } from '@/lib/agent/calculator-ui-contract'
import {
  compareCalculatorDomVerification,
  scoreCalculatorDomSnapshot,
  validateCalculatorFileRepair,
  validateCalculatorRepairPreservesContract,
} from '@/lib/agent/calculator-ui-regression'
import { classifyAppBuildTask, verifyImplementationCompleteness } from '@/lib/agent/implementation-verify'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'

const CALC_OBJECTIVE = 'Build a calculator app with keypad'

const WORKING_APP = `import { useEffect, useState } from 'react'
import './index.css'

export default function App() {
  const [display, setDisplay] = useState('0')
  const del = () => setDisplay((d) => d.slice(0, -1) || '0')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') del()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="calc-shell">
      <div className="calc-display" aria-live="polite">{display}</div>
      <div className="calc-grid">
        <button type="button" className="calc-btn" onClick={() => setDisplay('1')}>1</button>
        <button type="button" className="calc-btn" onClick={del} aria-label="Delete">⌫</button>
      </div>
    </div>
  )
}
`

const WORKING_CSS = `.calc-shell { max-width: 320px; margin: 0 auto; }
.calc-display { min-height: 48px; font-size: 1.5rem; }
.calc-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.calc-btn { min-height: 44px; }
@media (max-width: 480px) { .calc-shell { padding: 8px; } }
`

const REGRESSED_APP = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div>
      <div>{display}</div>
      <button type="button" onClick={() => setDisplay('1')}>1</button>
      <button type="button" onClick={() => setDisplay('2')}>2</button>
      <button type="button" onClick={() => setDisplay('3')}>3</button>
      <button type="button" onClick={() => setDisplay('4')}>4</button>
      <button type="button" onClick={() => setDisplay('5')}>5</button>
      <button type="button" onClick={() => setDisplay('6')}>6</button>
    </div>
  )
}
`

const REGRESSED_CSS = `button { padding: 2px; }
`

function goodSnapshot(): PreviewDomSnapshot {
  return {
    ok: true,
    classCounts: {
      'calc-shell': 1,
      'calc-display': 1,
      'calc-grid': 1,
      'calc-btn': 12,
    },
    buttons: [],
    inputs: [],
    visibleText: [],
    layout: {
      hasCalcShell: true,
      hasCalcDisplay: true,
      hasCalcGrid: true,
      hasCalcRoot: true,
      shellWidth: 300,
      shellHeight: 400,
      displayWidth: 280,
      displayHeight: 48,
      displayFontSizePx: 24,
      gridDisplay: 'grid',
      gridTemplateColumns: 'repeat(4, 1fr)',
      gridColumnCount: 4,
      rootDisplay: 'flex',
      rootJustifyContent: 'center',
      rootAlignItems: 'center',
      buttonSampleWidth: 48,
      buttonSampleHeight: 48,
      buttonCountInGrid: 12,
      hasMediaQueryRule: true,
    },
  }
}

function plainRowSnapshot(): PreviewDomSnapshot {
  return {
    ok: true,
    classCounts: {},
    buttons: Array.from({ length: 10 }, () => ({ text: '1' })),
    inputs: [],
    visibleText: [],
    layout: {
      hasCalcShell: false,
      hasCalcDisplay: false,
      hasCalcGrid: false,
      hasCalcRoot: false,
      shellWidth: 0,
      shellHeight: 0,
      displayWidth: 0,
      displayHeight: 0,
      displayFontSizePx: 0,
      gridDisplay: 'block',
      gridTemplateColumns: '',
      gridColumnCount: 0,
      rootDisplay: 'block',
      rootJustifyContent: 'normal',
      rootAlignItems: 'normal',
      buttonSampleWidth: 28,
      buttonSampleHeight: 22,
      buttonCountInGrid: 10,
      hasMediaQueryRule: false,
    },
  }
}

describe('calculator-ui-regression', () => {
  it('rejects repair that removes calc-grid from App', () => {
    const v = validateCalculatorRepairPreservesContract({
      beforeApp: WORKING_APP,
      afterApp: REGRESSED_APP,
    })
    expect(v.ok).toBe(false)
    expect(v.errors.some((e) => e.includes('calc-grid'))).toBe(true)
  })

  it('rejects repair that removes calc-grid CSS and @media', () => {
    const v = validateCalculatorRepairPreservesContract({
      beforeCss: WORKING_CSS,
      afterCss: REGRESSED_CSS,
    })
    expect(v.ok).toBe(false)
    expect(v.errors.length).toBeGreaterThan(0)
  })

  it('rejects worse post-repair DOM score vs baseline', () => {
    const before = scoreCalculatorDomSnapshot(goodSnapshot())
    const after = scoreCalculatorDomSnapshot(plainRowSnapshot())
    expect(before).toBeGreaterThan(after)
    const cmp = compareCalculatorDomVerification({
      beforeScore: before,
      afterScore: after,
      beforeSnapshot: goodSnapshot(),
      afterSnapshot: plainRowSnapshot(),
    })
    expect(cmp.accept).toBe(false)
  })

  it('patch validation rejects regressed calculator App', () => {
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: REGRESSED_APP,
      before: WORKING_APP,
      summary: 'ui fix',
    })
    const issues = validatePatchDetailed(patch, {
      beforeContent: WORKING_APP,
      allowFullRewrite: true,
      objective: CALC_OBJECTIVE,
    })
    expect(issues.some((i) => i.code === 'calculator_ui_regression')).toBe(true)
  })

  it('calculator UI fix objective never runs notes-app validation', () => {
    const uiFixObjective = buildUiFixRepairPrompt(CALC_OBJECTIVE, {
      checks: [],
      missingRequired: ['Keypad in CSS grid'],
    })
    expect(classifyAppBuildTask(uiFixObjective)).toBe('calculator')
    const result = verifyImplementationCompleteness({
      content: WORKING_APP,
      objective: uiFixObjective,
      path: 'src/App.tsx',
    })
    expect(result.ok).toBe(true)
    expect(result.issues.some((i) => i.message.includes('notes list'))).toBe(false)
  })

  it('classifies notes only for explicit notes-app tasks', () => {
    expect(classifyAppBuildTask('create a notes app with add and delete')).toBe('notes')
    expect(classifyAppBuildTask(CALC_OBJECTIVE)).toBe('calculator')
  })

  it('validateCalculatorFileRepair accepts additive improvements', () => {
    const improved = WORKING_APP.replace(
      'calc-btn" onClick={() => setDisplay(\'1\')}',
      'calc-btn" onClick={() => setDisplay(\'1\')} aria-label="one"'
    )
    const v = validateCalculatorFileRepair({
      path: 'src/App.tsx',
      before: WORKING_APP,
      after: improved,
      objective: CALC_OBJECTIVE,
    })
    expect(v.ok).toBe(true)
  })
})
