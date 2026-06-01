import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@/types'
import { buildGenericReactScaffold } from '@/lib/agent/full-regeneration/generic-scaffold'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import {
  PLACEHOLDER_OUTPUT_MESSAGE,
  userExplicitlyRequestedScaffold,
} from '@/lib/agent/scaffold-guard'
import {
  classifyAppBuildTask,
  hasMeaningfulCssChange,
  isImplementationDowngrade,
  verifyImplementationCompleteness,
} from '@/lib/agent/implementation-verify'

const PATH = 'src/App.tsx'
const CSS_PATH = 'src/index.css'

const WORKING_COUNTER = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="app">
      <p>{count}</p>
      <button type="button" onClick={() => setCount(count + 1)}>Increment</button>
      <button type="button" onClick={() => setCount(count - 1)}>Decrement</button>
      <button type="button" onClick={() => setCount(0)}>Reset</button>
    </div>
  )
}
`

const REAL_COUNTER = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="counter">
      <p className="count">{count}</p>
      <button type="button" onClick={() => setCount((c) => c + 1)}>+</button>
      <button type="button" onClick={() => setCount((c) => c - 1)}>-</button>
      <button type="button" onClick={() => setCount(0)}>Reset</button>
    </div>
  )
}
`

const REAL_NOTES = `import { useState } from 'react'

export default function App() {
  const [notes, setNotes] = useState<string[]>([])
  const [text, setText] = useState('')
  const addNote = () => {
    if (!text.trim()) return
    setNotes((prev) => [...prev, text.trim()])
    setText('')
  }
  const deleteNote = (i: number) => setNotes((prev) => prev.filter((_, idx) => idx !== i))
  return (
    <div className="notes">
      <input value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={addNote}>Add</button>
      <ul>
        {notes.map((n, i) => (
          <li key={i}>
            {n}
            <button type="button" onClick={() => deleteNote(i)}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
`

const FAKE_SHELL = `export default function App() {
  return (
    <div>
      <h1>Counter App</h1>
      <p>Build a counter with increment and reset buttons</p>
      <button type="button" disabled>Increment</button>
    </div>
  )
}
`

const fakeSettings = { ollamaBaseUrl: 'http://localhost:11434', model: 'test' } as AppSettings

describe('implementation-verify', () => {
  it('classifies counter and notes tasks', () => {
    expect(classifyAppBuildTask('build a counter app with increment and reset')).toBe('counter')
    expect(classifyAppBuildTask('create a notes app with add and delete')).toBe('notes')
    expect(classifyAppBuildTask('polish the css and modernize layout')).toBe('ui_polish')
  })

  it('classifies calculator before notes heuristics', () => {
    expect(classifyAppBuildTask('Build a calculator app with add and delete buttons')).toBe(
      'calculator'
    )
    const result = verifyImplementationCompleteness({
      content: `export default function App() {
  const [v, setV] = useState('0')
  return (
    <div className="calc-shell">
      <div className="calc-display">{v}</div>
      <div className="calc-grid">
        <button type="button" className="calc-btn" onClick={() => setV('1')}>1</button>
        <button type="button" className="calc-btn" onClick={() => setV('0')} aria-label="Delete">⌫</button>
      </div>
    </div>
  )
}`,
      objective: 'Build a calculator app with add and delete buttons',
      path: PATH,
    })
    expect(result.issues.some((i) => i.message.includes('notes list'))).toBe(false)
  })

  it('rejects placeholder scaffold content', () => {
    const scaffold = buildGenericReactScaffold({ path: PATH, objective: 'counter' })
    const result = verifyImplementationCompleteness({
      content: scaffold,
      objective: 'build a counter app',
      path: PATH,
    })
    expect(result.ok).toBe(false)
    expect(result.failureMessage).toBe(PLACEHOLDER_OUTPUT_MESSAGE)
  })

  it('accepts real counter with handlers', () => {
    const result = verifyImplementationCompleteness({
      content: REAL_COUNTER,
      objective: 'build a counter app with increment decrement and reset',
      path: PATH,
    })
    expect(result.ok).toBe(true)
  })

  it('rejects counter request without real handlers', () => {
    const result = verifyImplementationCompleteness({
      content: FAKE_SHELL,
      objective: 'build a counter app with increment and reset buttons',
      path: PATH,
    })
    expect(result.ok).toBe(false)
  })

  it('rejects generic build with accessibility gaps', () => {
    const content = `export default function App() {
  return (
    <div>
      <button type="button"></button>
      <input type="text" />
    </div>
  )
}`
    const result = verifyImplementationCompleteness({
      content,
      objective: 'build a productivity dashboard app with form input and buttons',
      path: PATH,
    })
    expect(result.ok).toBe(false)
    expect(result.issues.some((i) => i.code === 'accessibility')).toBe(true)
  })

  it('accepts real notes add/delete behavior', () => {
    const result = verifyImplementationCompleteness({
      content: REAL_NOTES,
      objective: 'build a notes app with add and delete',
      path: PATH,
    })
    expect(result.ok).toBe(true)
  })

  it('requires meaningful CSS for ui polish tasks', () => {
    const before = ':root { color: black; }\n.app { padding: 1rem; }'
    const same = before
    const polished = `${before}\n.app { padding: 2rem; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }\nbutton { cursor: pointer; }`
    expect(hasMeaningfulCssChange(before, same)).toBe(false)
    expect(hasMeaningfulCssChange(before, polished)).toBe(true)
    const reject = verifyImplementationCompleteness({
      content: same,
      before,
      objective: 'polish the css and modernize the layout',
      path: CSS_PATH,
    })
    expect(reject.ok).toBe(false)
  })

  it('detects downgrade from working app to placeholder', () => {
    const scaffold = buildGenericReactScaffold({ path: PATH, objective: 'app' })
    expect(isImplementationDowngrade(WORKING_COUNTER, scaffold, 'improve the counter ui')).toBe(
      true
    )
    expect(
      isImplementationDowngrade(WORKING_COUNTER, REAL_COUNTER, 'improve the counter ui')
    ).toBe(false)
  })

  it('allows scaffold only when user explicitly requests', () => {
    const scaffold = buildGenericReactScaffold({ path: PATH, objective: 'app' })
    expect(userExplicitlyRequestedScaffold('create starter scaffold')).toBe(true)
    const result = verifyImplementationCompleteness({
      content: scaffold,
      objective: 'create starter scaffold for my app',
      path: PATH,
      allowScaffold: true,
    })
    expect(result.ok).toBe(true)
  })

  it('patch validation rejects incomplete counter implementation', () => {
    const patch = buildDirectFullRewritePatch({
      path: PATH,
      fullContent: FAKE_SHELL,
      before: WORKING_COUNTER,
      summary: 'counter',
    })
    const issues = validatePatchDetailed(patch, {
      beforeContent: WORKING_COUNTER,
      allowFullRewrite: true,
      validationMode: 'regeneration',
      objective: 'build a counter app with increment and reset',
    })
    expect(issues.length).toBeGreaterThan(0)
  })

  it('model failure preserves files via pipeline', async () => {
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'build a dashboard',
      before: WORKING_COUNTER,
      settings: fakeSettings,
      rawModelOutput: JSON.stringify({ failure: true, reason: 'cannot implement dashboard' }),
    })
    expect(result.ok).toBe(false)
    expect(result.fullContent).toBeNull()
  })
})
