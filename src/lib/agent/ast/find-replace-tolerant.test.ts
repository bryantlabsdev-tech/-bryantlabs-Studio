import { describe, expect, it } from 'vitest'
import {
  applyTolerantFindReplace,
  normalizeLineEndings,
} from '@/lib/agent/ast/find-replace-tolerant'

const SOURCE = `export default function NumberButton() {
  return <button>Test Button</button>
}
`

describe('normalizeLineEndings', () => {
  it('converts CRLF to LF', () => {
    expect(normalizeLineEndings('a\r\nb')).toBe('a\nb')
  })
})

describe('applyTolerantFindReplace — NumberButton fixture', () => {
  it('exact match', () => {
    const r = applyTolerantFindReplace(SOURCE, 'Test Button', '42')
    expect(r.ok).toBe(true)
    expect(r.content).toContain('42')
    expect(r.attempt).toBe('exact')
  })

  it('indent-insensitive block match', () => {
    const find = `  return <button>Test Button</button>`
    const replace = `  return <button type="button">{value}</button>`
    const r = applyTolerantFindReplace(SOURCE, find, replace)
    expect(r.ok).toBe(true)
    expect(r.content).toContain('{value}')
  })

  it('smaller snippet when full block mismatches', () => {
    const find = `export default function NumberButton() {
  return <button>Test Button</button>
};`
    const replace = 'export default function NumberButton() { return null }'
    const r = applyTolerantFindReplace(SOURCE, find, replace, {
      allowSmallerSnippet: true,
    })
    expect(r.ok).toBe(true)
    expect(['smaller_snippet', 'no_trailing_semicolon']).toContain(r.attempt)
  })
})
