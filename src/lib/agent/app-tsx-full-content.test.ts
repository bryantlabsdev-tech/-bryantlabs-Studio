import { describe, expect, it } from 'vitest'
import {
  looksLikeJsxOnlyAppBody,
  validateAppEntryTsxFullContent,
  wrapJsxOnlyAsAppModule,
} from '@/lib/agent/app-tsx-full-content'

const APP_PATH = 'src/App.tsx'

const JSX_ONLY = `<div style={{ padding: 24, fontFamily: 'system-ui' }}>
  <h1>Calculator</h1>
  <button type="button">7</button>
</div>`

const PLACEHOLDER_MODULE = `export default function App() {
  return (
    <div>
      {/* Add calculator UI components here */}
    </div>
  )
}
`

const VALID_MODULE = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div className="calc-shell">
      <output>{display}</output>
      <button type="button" onClick={() => setDisplay('1')}>1</button>
    </div>
  )
}
`

describe('wrapJsxOnlyAsAppModule', () => {
  it('detects JSX-only fullContent', () => {
    expect(looksLikeJsxOnlyAppBody(JSX_ONLY)).toBe(true)
    expect(looksLikeJsxOnlyAppBody(VALID_MODULE)).toBe(false)
  })

  it('wraps JSX-only into export default function App()', () => {
    const { content, wrapped } = wrapJsxOnlyAsAppModule(JSX_ONLY)
    expect(wrapped).toBe(true)
    expect(content).toContain('export default function App()')
    expect(content).toContain('return (')
    expect(content).toContain('<div style={{ padding: 24')
  })
})

describe('validateAppEntryTsxFullContent', () => {
  it('accepts wrapped JSX-only as valid App.tsx', () => {
    const result = validateAppEntryTsxFullContent(APP_PATH, JSX_ONLY)
    expect(result.wrappedJsxOnly).toBe(true)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('export default function App()')
    expect(result.errors).toHaveLength(0)
  })

  it('rejects placeholder-only App module', () => {
    const result = validateAppEntryTsxFullContent(APP_PATH, PLACEHOLDER_MODULE)
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => /placeholder/i.test(e))).toBe(true)
  })

  it('accepts complete valid App.tsx module', () => {
    const result = validateAppEntryTsxFullContent(APP_PATH, VALID_MODULE)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('calc-shell')
    expect(result.wrappedJsxOnly).toBe(false)
  })
})
