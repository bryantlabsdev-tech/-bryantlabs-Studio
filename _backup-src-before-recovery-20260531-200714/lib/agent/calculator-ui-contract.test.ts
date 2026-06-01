import { describe, expect, it } from 'vitest'
import {
  normalizeCalculatorStylesheetContentDetailed,
  shouldRetryUiFixNotNoProgress,
  shouldSuppressNoProgressRollback,
  validateCalculatorAppTsx,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import { validateRawFileContent } from '@/lib/agent/broad-ui-direct-generation'
import { buildVerificationRetryPrompt } from '@/lib/agent/task-verification'
import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'

const CALC_OBJECTIVE = 'Build a calculator app with keypad'

const WRONG_APP = `import { useState } from 'react'

export default function App() {
  const [v, setV] = useState('0')
  return (
    <div className="calculator">
      <div className="display">{v}</div>
      <div className="grid">
        <button type="button" onClick={() => setV('1')}>1</button>
      </div>
    </div>
  )
}
`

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

const WRONG_CSS = `.calculator {
  padding: 1rem;
}
.display {
  font-size: 2rem;
}
.grid {
  display: flex;
}
`

const VALID_CSS = `html,
body,
#root {
  min-height: 100vh;
}

#root {
  display: flex;
  align-items: center;
  justify-content: center;
}

.calc-root {
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
}

.calc-shell {
  width: min(100%, 360px);
  padding: 1rem;
}

.calc-display {
  font-size: 2rem;
  margin-bottom: 0.75rem;
}

.calc-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
}

.calc-btn {
  min-height: 48px;
  padding: 0.75rem;
}

.calc-btn--operator {
  color: #8b9cff;
}

.calc-btn--equals {
  background: #6c5ce7;
}

@media (max-width: 380px) {
  .calc-shell {
    padding: 0.75rem;
  }
  .calc-btn {
    min-height: 44px;
  }
}
`

describe('validateCalculatorAppTsx', () => {
  it('rejects .calculator / .display / .grid class names', () => {
    const v = validateCalculatorAppTsx(WRONG_APP)
    expect(v.ok).toBe(false)
    expect(v.errors.some((e) => /calculator|calc-shell/i.test(e))).toBe(true)
  })

  it('rejects App.css import', () => {
    const bad = VALID_APP.replace("import './index.css'", "import './App.css'")
    const v = validateCalculatorAppTsx(bad)
    expect(v.ok).toBe(false)
    expect(v.errors.some((e) => /App\.css/i.test(e))).toBe(true)
  })

  it('accepts calc-shell, calc-display, calc-grid, calc-btn', () => {
    const v = validateCalculatorAppTsx(VALID_APP)
    expect(v.ok).toBe(true)
  })
})

describe('validateCalculatorIndexCss', () => {
  it('rejects generic .calculator/.display/.grid selectors', () => {
    const v = validateCalculatorIndexCss(WRONG_CSS)
    expect(v.ok).toBe(false)
  })

  it('accepts CSS after stripping leading "css " label', () => {
    const v = validateCalculatorIndexCss(`css ${VALID_CSS}`)
    expect(v.ok).toBe(true)
  })

  it('rejects .calc-btn shorter than 44px', () => {
    const shortBtn = VALID_CSS.replace('min-height: 48px', 'min-height: 32px')
    const v = validateCalculatorIndexCss(shortBtn)
    expect(v.ok).toBe(false)
    expect(v.errors.some((e) => /44px/i.test(e))).toBe(true)
  })

  it('accepts contract CSS with grid and @media', () => {
    const v = validateCalculatorIndexCss(VALID_CSS)
    expect(v.ok).toBe(true)
  })
})

describe('normalizeCalculatorStylesheetContentDetailed', () => {
  it('strips leading css label before body rule', () => {
    const r = normalizeCalculatorStylesheetContentDetailed('css body { margin: 0; }')
    expect(r.cssLanguageLabelStripped).toBe(true)
    expect(r.content).toBe('body { margin: 0; }')
  })

  it('strips ```css fences', () => {
    const r = normalizeCalculatorStylesheetContentDetailed('```css\nbody { margin: 0; }\n```')
    expect(r.cssLanguageLabelStripped).toBe(true)
    expect(r.content).toBe('body { margin: 0; }')
  })

  it('strips css newline prefix', () => {
    const r = normalizeCalculatorStylesheetContentDetailed(`css\n:root { color: red; }`)
    expect(r.cssLanguageLabelStripped).toBe(true)
    expect(r.content).toBe(':root { color: red; }')
  })
})

describe('validateRawFileContent integration', () => {
  it('fails pre-apply for wrong App classes on calculator task', () => {
    const v = validateRawFileContent('src/App.tsx', WRONG_APP, CALC_OBJECTIVE)
    expect(v.ok).toBe(false)
  })

  it('passes pre-apply for contract App on calculator task', () => {
    const v = validateRawFileContent('src/App.tsx', VALID_APP, CALC_OBJECTIVE)
    expect(v.ok).toBe(true)
  })

  it('fails pre-apply for wrong CSS on calculator task', () => {
    const v = validateRawFileContent('src/index.css', WRONG_CSS, CALC_OBJECTIVE)
    expect(v.ok).toBe(false)
  })
})

describe('buildUiFixRepairPrompt', () => {
  it('mentions build passed and exact selectors', () => {
    const result: TaskVerificationResult = {
      profileId: 'calculator_upgrade',
      taskStatus: 'needs_ui_fix',
      checks: [
        {
          id: 'preview_calc_css_grid',
          label: 'Keypad in CSS grid',
          required: true,
          passed: false,
          detail: 'Missing .calc-grid — keypad must use display:grid',
        },
      ],
      missingRequired: ['Keypad in CSS grid'],
      technical: {
        patchesApplied: true,
        buildPassed: true,
        previewRunning: true,
        diagnosticsClear: true,
      },
    }
    const prompt = buildVerificationRetryPrompt('Build calculator', result, {
      appContent: VALID_APP,
    })
    expect(prompt).toContain('index.css ONLY')
    expect(prompt).toContain('calc-grid')
    expect(prompt).toContain('.calc-grid')
    expect(prompt).toContain('display:grid')
  })
})

describe('shouldRetryUiFixNotNoProgress', () => {
  it('is true when build passed and needs_ui_fix', () => {
    expect(
      shouldRetryUiFixNotNoProgress({
        taskStatus: 'needs_ui_fix',
        buildPassed: true,
      })
    ).toBe(true)
  })

  it('is false when build failed', () => {
    expect(
      shouldRetryUiFixNotNoProgress({
        taskStatus: 'needs_ui_fix',
        buildPassed: false,
      })
    ).toBe(false)
  })
})

describe('shouldSuppressNoProgressRollback', () => {
  it('is true for verifier_error when build passed', () => {
    expect(
      shouldSuppressNoProgressRollback({
        taskStatus: 'verifier_error',
        buildPassed: true,
      })
    ).toBe(true)
  })
})
