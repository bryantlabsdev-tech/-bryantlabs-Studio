/**
 * Deterministic calculator UI — authored in code, never model-generated.
 * Used when broad-rebuild model rewrites fail validation.
 */

export const CALCULATOR_TEMPLATE_ID = 'calculator-v1'

export function buildCalculatorAppTsx(): string {
  return `import { useCallback, useEffect, useState } from 'react'

type Op = '+' | '-' | '×' | '÷'

function formatDisplay(value: string): string {
  if (value.length > 12) return Number(value).toExponential(6)
  return value
}

export default function App() {
  const [display, setDisplay] = useState('0')
  const [stored, setStored] = useState<number | null>(null)
  const [pendingOp, setPendingOp] = useState<Op | null>(null)
  const [fresh, setFresh] = useState(true)

  const inputDigit = useCallback((d: string) => {
    setDisplay((prev) => {
      if (fresh || prev === '0') {
        setFresh(false)
        return d === '.' ? '0.' : d
      }
      if (d === '.' && prev.includes('.')) return prev
      return prev + d
    })
  }, [fresh])

  const clearAll = useCallback(() => {
    setDisplay('0')
    setStored(null)
    setPendingOp(null)
    setFresh(true)
  }, [])

  const del = useCallback(() => {
    setDisplay((prev) => {
      if (fresh) return '0'
      const next = prev.slice(0, -1)
      return next.length ? next : '0'
    })
  }, [fresh])

  const applyPending = useCallback(
    (next: number) => {
      if (stored == null || !pendingOp) {
        setStored(next)
        setPendingOp(null)
        setFresh(true)
        setDisplay(String(next))
        return
      }
      let result = next
      switch (pendingOp) {
        case '+':
          result = stored + next
          break
        case '-':
          result = stored - next
          break
        case '×':
          result = stored * next
          break
        case '÷':
          result = next === 0 ? NaN : stored / next
          break
      }
      const out = Number.isFinite(result) ? String(result) : 'Error'
      setStored(null)
      setPendingOp(null)
      setFresh(true)
      setDisplay(out)
    },
    [stored, pendingOp]
  )

  const pickOp = useCallback(
    (op: Op) => {
      const current = Number(display)
      if (!Number.isFinite(current)) {
        clearAll()
        return
      }
      if (pendingOp != null && stored != null && !fresh) {
        applyPending(current)
        const after = Number(display)
        if (!Number.isFinite(after)) return
        setStored(after)
      } else {
        setStored(current)
      }
      setPendingOp(op)
      setFresh(true)
    },
    [display, fresh, pendingOp, stored, applyPending, clearAll]
  )

  const equals = useCallback(() => {
    const current = Number(display)
    if (!Number.isFinite(current)) {
      clearAll()
      return
    }
    applyPending(current)
  }, [display, applyPending, clearAll])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        inputDigit(e.key)
        return
      }
      if (e.key === '.') {
        inputDigit('.')
        return
      }
      if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault()
        equals()
        return
      }
      if (e.key === 'Escape') {
        clearAll()
        return
      }
      if (e.key === 'Backspace') {
        del()
        return
      }
      if (e.key === '+') pickOp('+')
      if (e.key === '-') pickOp('-')
      if (e.key === '*') pickOp('×')
      if (e.key === '/') pickOp('÷')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inputDigit, equals, clearAll, del, pickOp])

  return (
    <div className="calc-root">
      <div className="calc-shell">
        <div className="calc-display" aria-live="polite">
          {formatDisplay(display)}
        </div>
        <div className="calc-grid">
          <button type="button" className="calc-btn calc-fn" onClick={clearAll} aria-label="Clear">
            C
          </button>
          <button type="button" className="calc-btn calc-fn" onClick={del} aria-label="Delete">
            DEL
          </button>
          <button type="button" className="calc-btn calc-op" onClick={() => pickOp('÷')} aria-label="Divide">
            ÷
          </button>
          <button type="button" className="calc-btn calc-op" onClick={() => pickOp('×')} aria-label="Multiply">
            ×
          </button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('7')}>7</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('8')}>8</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('9')}>9</button>
          <button type="button" className="calc-btn calc-op" onClick={() => pickOp('-')} aria-label="Subtract">
            -
          </button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('4')}>4</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('5')}>5</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('6')}>6</button>
          <button type="button" className="calc-btn calc-op" onClick={() => pickOp('+')} aria-label="Add">
            +
          </button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('1')}>1</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('2')}>2</button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('3')}>3</button>
          <button
            type="button"
            className="calc-btn calc-eq calc-span-row"
            onClick={equals}
            aria-label="Equals"
          >
            =
          </button>
          <button type="button" className="calc-btn calc-span-col" onClick={() => inputDigit('0')}>
            0
          </button>
          <button type="button" className="calc-btn" onClick={() => inputDigit('.')}>
            .
          </button>
        </div>
      </div>
    </div>
  )
}
`
}

/** Full calculator stylesheet (replaces index.css content for fallback). */
export function buildCalculatorIndexCss(): string {
  return `/* BLAI built-in calculator template */
:root {
  color-scheme: dark;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#root {
  min-height: 100vh;
}

body {
  margin: 0;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: #06070a;
  color: #e8eaef;
}

#root {
  display: flex;
  align-items: center;
  justify-content: center;
}

.calc-root {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
    max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
  background: radial-gradient(ellipse at top, #14182a 0%, #06070a 55%);
}

.calc-shell {
  width: min(100%, 360px);
  border-radius: 1rem;
  border: 1px solid #2a2f3d;
  background: #12141c;
  padding: 1rem;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
}

.calc-display {
  text-align: right;
  font-size: clamp(1.5rem, 5vw, 2rem);
  font-variant-numeric: tabular-nums;
  padding: 0.75rem 1rem;
  margin-bottom: 0.75rem;
  border-radius: 0.5rem;
  background: #0a0b10;
  border: 1px solid #2a2f3d;
  min-height: 3rem;
  overflow: hidden;
  word-break: break-all;
}

.calc-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
}

.calc-btn {
  font: inherit;
  font-size: clamp(1rem, 3.5vw, 1.1rem);
  padding: 0.85rem 0.5rem;
  min-height: 48px;
  border-radius: 0.5rem;
  border: 1px solid #2a2f3d;
  background: #1a1d28;
  color: #e8eaef;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.calc-btn:hover {
  background: #252a38;
}

.calc-btn:active {
  transform: scale(0.97);
}

.calc-fn {
  color: #f5a623;
}

.calc-op {
  color: #8b9cff;
}

.calc-eq {
  background: #6c5ce7;
  color: white;
  border-color: transparent;
}

.calc-eq:hover {
  background: #7d6ff0;
}

.calc-span-row {
  grid-row: span 2;
}

.calc-span-col {
  grid-column: span 2;
}

@media (max-width: 380px) {
  .calc-shell {
    padding: 0.75rem;
  }
  .calc-btn {
    padding: 0.7rem 0.35rem;
    min-height: 44px;
  }
}
`
}

export function companionCssPath(appPath: string): string {
  if (appPath.includes('/src/')) return 'src/index.css'
  return 'index.css'
}

export function normalizeAppEntryPath(path: string): string {
  const p = path.replace(/\\/g, '/')
  if (p.toLowerCase().endsWith('app.tsx') || p.toLowerCase().endsWith('app.jsx')) {
    return p
  }
  return 'src/App.tsx'
}
