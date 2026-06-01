import { describe, expect, it } from 'vitest'
import {
  aggregateSliceReduction,
  applyFileSlicingToMessages,
  sliceFileForCloud,
} from '@/lib/ai/cloud-file-slice'

const SAMPLE_CSS = `@import './vars.css';

:root {
  --primary: blue;
}

.header {
  display: flex;
  padding: 1rem;
  background: #111;
}

.button {
  color: white;
  background: #333;
  padding: 0.5rem 1rem;
}

.sidebar {
  width: 240px;
  background: #222;
}

.footer {
  margin-top: 2rem;
  font-size: 12px;
}
`

const SAMPLE_APP_TSX = `import React, { useState } from 'react'
import './App.css'

export default function App() {
  const [count, setCount] = useState(0)

  function handleIncrement() {
    setCount((c) => c + 1)
  }

  return (
    <div className="app">
      <header className="header">
        <h1>Welcome</h1>
      </header>
      <main>
        <p>Count: {count}</p>
        <button className="button" onClick={handleIncrement}>
          Increment
        </button>
      </main>
      <footer className="footer">© 2024</footer>
    </div>
  )
}

${Array.from({ length: 45 }, (_, i) => `// legacy-padding-${i}`).join('\n')}

export function UnusedWidget() {
  return <div>unused</div>
}
`

describe('cloud-file-slice', () => {
  it('CSS edit slices matching rule block only', () => {
    const result = sliceFileForCloud({
      path: 'src/styles/App.css',
      content: SAMPLE_CSS,
      task: 'Change the .button background color to red',
    })

    expect(result.diagnostics.strategy).toBe('css-rules')
    expect(result.content).toContain('.button')
    expect(result.content).not.toContain('.sidebar')
    expect(result.content).toContain('RELEVANT SECTION START')
    expect(result.diagnostics.reductionPercent).toBeGreaterThanOrEqual(5)
  })

  it('JSX edit slices component region with imports and return', () => {
    const result = sliceFileForCloud({
      path: 'src/App.tsx',
      content: SAMPLE_APP_TSX,
      task: 'Update the button label and handleIncrement in App.tsx',
    })

    expect(result.diagnostics.strategy).toBe('jsx-region')
    expect(result.content).toContain('import React')
    expect(result.content).toContain('handleIncrement')
    expect(result.content).toContain('className="button"')
    expect(result.content).not.toContain('UnusedWidget')
    expect(result.diagnostics.reductionPercent).toBeGreaterThanOrEqual(15)
  })

  it('small edits reduce token usage substantially on medium CSS file', () => {
    const bigCss =
      SAMPLE_CSS +
      '\n' +
      Array.from({ length: 40 }, (_, i) => `.block-${i} { margin: ${i}px; }`).join('\n')

    const result = sliceFileForCloud({
      path: 'src/index.css',
      content: bigCss,
      task: 'Tweak .button padding',
    })

    expect(result.diagnostics.originalChars).toBeGreaterThan(1200)
    expect(result.diagnostics.slicedChars).toBeLessThan(
      result.diagnostics.originalChars * 0.6
    )
    expect(result.diagnostics.reductionPercent).toBeGreaterThanOrEqual(50)
  })

  it('escalates to full file for broad rebuild tasks', () => {
    const result = sliceFileForCloud({
      path: 'src/App.tsx',
      content: SAMPLE_APP_TSX,
      task: 'Rebuild the entire dashboard from scratch',
    })
    expect(result.usedFullFile).toBe(true)
    expect(result.diagnostics.strategy).toBe('escalated-full')
  })

  it('applyFileSlicingToMessages slices read_file tool output', () => {
    const messages = [
      {
        role: 'user',
        content: `Conversation:
[read_file result]
Read src/styles/App.css (40 lines) — Found component

${SAMPLE_CSS}`,
      },
    ]
    const { messages: out, diagnostics } = applyFileSlicingToMessages(
      messages,
      'Change .button color'
    )
    expect(diagnostics.length).toBe(1)
    expect(out[0].content).toContain('RELEVANT SECTION START')
    expect(out[0].content).toContain('File slice:')
  })

  it('aggregateSliceReduction sums diagnostics', () => {
    const bigCss =
      SAMPLE_CSS +
      '\n' +
      Array.from({ length: 30 }, (_, i) => `.extra-${i} { color: #${i}${i}${i}; }`).join('\n')
    const a = sliceFileForCloud({
      path: 'src/a.css',
      content: bigCss,
      task: 'edit .button color',
    })
    expect(a.diagnostics.strategy).toBe('css-rules')
    const agg = aggregateSliceReduction([a.diagnostics])
    expect(agg.totalOriginal).toBeGreaterThan(agg.totalSliced)
    expect(agg.reductionPercent).toBeGreaterThan(0)
  })
})
