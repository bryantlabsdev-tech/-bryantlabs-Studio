/** Deterministic counter app template. */
export function buildCounterAppTsx(): string {
  return `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)

  return (
    <div className="counter-shell">
      <div className="counter-display" aria-live="polite">{count}</div>
      <div className="counter-actions">
        <button type="button" className="counter-btn" onClick={() => setCount((c) => c - 1)}>−</button>
        <button type="button" className="counter-btn" onClick={() => setCount(0)}>Reset</button>
        <button type="button" className="counter-btn" onClick={() => setCount((c) => c + 1)}>+</button>
      </div>
    </div>
  )
}
`
}

export function buildCounterIndexCss(): string {
  return `/* BLAI built-in counter template */
body { margin: 0; min-height: 100vh; font-family: system-ui, sans-serif; background: #0a0b10; color: #e8eaef; }
#root { min-height: 100vh; }
html, body, #root { min-height: 100vh; margin: 0; }
#root { display: flex; align-items: center; justify-content: center; }
.counter-shell { text-align: center; padding: 2rem; background: #12141c; border-radius: 1rem; border: 1px solid #2a2f3d; }
.counter-display { font-size: 3rem; font-variant-numeric: tabular-nums; margin: 1rem 0; }
.counter-actions { display: flex; gap: 0.5rem; justify-content: center; }
.counter-btn { min-width: 3rem; padding: 0.75rem 1rem; font-size: 1.25rem; border-radius: 0.5rem; border: 1px solid #2a2f3d; background: #1a1d28; color: inherit; cursor: pointer; }
`
}
