import { describe, expect, it } from 'vitest'
import {
  evaluateCalculatorLayout,
  isCalcGridVerified,
  isCalculatorCentered,
  looksLikePlainRowCalculator,
} from '@/lib/agent/preview-verification/calculator-layout-metrics'
import {
  bodyCenteredCalculatorLayoutMetrics,
  plainRowCalculatorLayoutMetrics,
  rootIdCenteredCalculatorLayoutMetrics,
  templateCalculatorLayoutMetrics,
} from '@/lib/agent/task-verification/preview-dom-calculator'
import { buildCalculatorDomCheck } from '@/lib/agent/task-verification/preview-dom-calculator'
import {
  cssDeclaresCalculatorPageCentering,
  shouldRepairCalculatorCssOnly,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import { buildVerificationRetryPrompt } from '@/lib/agent/task-verification'
import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'

const VALID_APP = `import { useEffect, useState } from 'react'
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
        <button type="button" className="calc-btn calc-btn--operator" onClick={() => setDisplay('+')}>+</button>
        <button type="button" className="calc-btn calc-btn--equals" onClick={() => setDisplay('=')}>=</button>
        <button type="button" className="calc-btn" onClick={del} aria-label="Delete">⌫</button>
      </div>
    </div>
  )
}
`

const BODY_CENTERED_CSS = `html, body, #root { min-height: 100vh; }
body {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.calc-shell { width: 320px; padding: 1rem; }
.calc-display { font-size: 2rem; min-height: 3rem; }
.calc-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; }
.calc-btn { min-height: 48px; }
@media (max-width: 380px) { .calc-btn { min-height: 44px; } }
`

const ROOT_CENTERED_CSS = `html, body, #root { min-height: 100vh; }
#root {
  display: flex;
  align-items: center;
  justify-content: center;
}
.calc-shell { width: 320px; }
.calc-display { font-size: 2rem; min-height: 3rem; }
.calc-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; }
.calc-btn { min-height: 48px; }
@media (max-width: 380px) { .calc-shell { padding: 0.75rem; } }
`

describe('calculator layout metrics', () => {
  it('styled calculator grid layout passes', () => {
    const result = evaluateCalculatorLayout(templateCalculatorLayoutMetrics())
    expect(result.passed).toBe(true)
    expect(result.issues).toHaveLength(0)
  })

  it('body-centered calculator passes centering check', () => {
    const metrics = bodyCenteredCalculatorLayoutMetrics()
    expect(isCalculatorCentered(metrics)).toBe(true)
    const check = buildCalculatorDomCheck('preview_calc_centered', {
      ok: true,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: { 'calc-shell': 1, 'calc-grid': 1, 'calc-display': 1, 'calc-btn': 16 },
      layout: metrics,
    })
    expect(check.passed).toBe(true)
    expect(check.detail).toContain('body')
  })

  it('#root-centered calculator passes centering check', () => {
    const metrics = rootIdCenteredCalculatorLayoutMetrics()
    expect(isCalculatorCentered(metrics)).toBe(true)
    const check = buildCalculatorDomCheck('preview_calc_centered', {
      ok: true,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: { 'calc-shell': 1 },
      layout: metrics,
    })
    expect(check.passed).toBe(true)
    expect(check.detail).toContain('#root')
  })

  it('.calc-grid display grid with calc-btn children passes grid check', () => {
    const metrics = templateCalculatorLayoutMetrics()
    expect(isCalcGridVerified(metrics)).toBe(true)
    const check = buildCalculatorDomCheck('preview_calc_css_grid', {
      ok: true,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: { 'calc-grid': 1, 'calc-btn': 16 },
      layout: metrics,
    })
    expect(check.passed).toBe(true)
    expect(check.detail).toContain('CSS grid')
  })

  it('plain row of tiny buttons fails', () => {
    const metrics = plainRowCalculatorLayoutMetrics()
    const result = evaluateCalculatorLayout(metrics)
    expect(result.passed).toBe(false)
    expect(result.issues.join(' ')).toMatch(/container|grid|centered|small|responsive/i)
    expect(
      looksLikePlainRowCalculator({
        classCounts: {},
        buttons: Array(12).fill({ text: '1' }),
        layout: metrics,
      })
    ).toBe(true)
  })
})

describe('calculator CSS contract centering', () => {
  it('accepts body-centered CSS', () => {
    expect(cssDeclaresCalculatorPageCentering(BODY_CENTERED_CSS)).toBe(true)
    expect(validateCalculatorIndexCss(BODY_CENTERED_CSS).ok).toBe(true)
  })

  it('accepts #root-centered CSS', () => {
    expect(cssDeclaresCalculatorPageCentering(ROOT_CENTERED_CSS)).toBe(true)
    expect(validateCalculatorIndexCss(ROOT_CENTERED_CSS).ok).toBe(true)
  })
})

describe('CSS-only UI fix routing', () => {
  const domOnlyResult: TaskVerificationResult = {
    profileId: 'calculator_upgrade',
    taskStatus: 'needs_ui_fix',
    checks: [
      {
        id: 'preview_calc_centered',
        label: 'Calculator centered on page',
        required: true,
        passed: false,
        detail: 'Not centered',
      },
      {
        id: 'preview_calc_css_grid',
        label: 'Keypad in CSS grid',
        required: true,
        passed: false,
        detail: 'Grid check failed',
      },
    ],
    missingRequired: ['Calculator centered on page', 'Keypad in CSS grid'],
    technical: {
      patchesApplied: true,
      buildPassed: true,
      previewRunning: true,
      diagnosticsClear: true,
    },
  }

  it('build passed + DOM-only fail triggers index.css repair only', () => {
    expect(
      shouldRepairCalculatorCssOnly({
        result: domOnlyResult,
        appContent: VALID_APP,
        objective: 'Build calculator',
        taskStatus: 'needs_ui_fix',
      })
    ).toBe(true)
    const prompt = buildVerificationRetryPrompt('Build calculator', domOnlyResult, {
      appContent: VALID_APP,
    })
    expect(prompt).toContain('index.css ONLY')
    expect(prompt).toMatch(/Do NOT regenerate.*App\.tsx/i)
  })
})
