/**
 * Minimal known-good calculator App.tsx — used when model TSX fails parse twice.
 * Typed, no implicit any, string display + string button labels.
 */
export const MINIMAL_CALCULATOR_TEMPLATE_ID = 'minimal-calculator-v1'

export function buildMinimalCalculatorFallbackAppTsx(): string {
  return `import { useCallback, useState } from 'react'

export default function App() {
  const buttons: string[] = [
    '7', '8', '9', '/',
    '4', '5', '6', '*',
    '1', '2', '3', '-',
    '0', '.', '=', '+',
    'C',
  ]
  const [display, setDisplay] = useState<string>('0')

  const press = useCallback(
    (key: string) => {
      if (key === 'C') {
        setDisplay('0')
        return
      }
      if (key === '=') {
        try {
          const expr = display.replace(/×/g, '*').replace(/÷/g, '/')
          const value = Function('"use strict"; return (' + expr + ')')() as number
          setDisplay(Number.isFinite(value) ? String(value) : 'Error')
        } catch {
          setDisplay('Error')
        }
        return
      }
      setDisplay((prev: string) => {
        if (prev === '0' && key !== '.') return key
        if (/[+\\-*/]$/.test(key) && /[+\\-*/]$/.test(prev)) {
          return prev.slice(0, -1) + key
        }
        return prev + key
      })
    },
    [display]
  )

  return (
    <div className="calculator">
      <output className="display" aria-live="polite">
        {display}
      </output>
      <div className="keypad">
        {buttons.map((label: string) => (
          <button key={label} type="button" onClick={() => press(label)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
`
}
