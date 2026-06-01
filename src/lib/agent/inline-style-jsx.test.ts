import { describe, expect, it } from 'vitest'
import { applySurgicalPatch } from '@/lib/agent/ast/apply'

const APP_WITH_INLINE_STYLE = `export default function App() {
  return (
    <div style={{ padding: 16, backgroundColor: '#111' }}>
      <h1>Counter</h1>
      <button>Increment</button>
    </div>
  )
}
`

describe('inline style JSX stabilization', () => {
  it('rejects partial find/replace that splits style={{...}} object', async () => {
    const result = await applySurgicalPatch({
      filePath: 'src/App.tsx',
      source: APP_WITH_INLINE_STYLE,
      find: 'style={{ padding: 16,',
      replace: "className='counterRoot'",
    })

    expect(result.ok).toBe(false)
    expect(result.error ?? '').toMatch(/inline style object/i)
  })

  it('accepts full regeneration rewrite for style-to-className migration', async () => {
    const rewritten = `export default function App() {
  return (
    <div className="counterRoot">
      <h1>Counter</h1>
      <button className="counterBtn">Increment</button>
    </div>
  )
}
`
    const result = await applySurgicalPatch({
      filePath: 'src/App.tsx',
      source: APP_WITH_INLINE_STYLE,
      fullContent: rewritten,
      allowFullRewrite: true,
    })

    expect(result.ok).toBe(true)
    expect(result.strategy).toBe('full_file')
    expect(result.content).toContain('className="counterRoot"')
    expect(result.content).not.toContain('style={{')
  })
})
