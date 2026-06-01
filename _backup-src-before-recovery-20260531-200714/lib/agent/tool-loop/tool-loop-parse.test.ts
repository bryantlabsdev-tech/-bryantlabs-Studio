import { describe, expect, it } from 'vitest'
import {
  analyzeResponseShape,
  extractAndRepairToolJson,
  findBalancedObjectEnd,
} from '@/lib/agent/tool-loop/tool-loop-parse'

describe('tool-loop JSON extraction', () => {
  it('extracts JSON after leading prose', () => {
    const raw = `Sure, I will read the file.
{ "tool": "read_file", "args": { "path": "src/App.tsx" } }
Thanks!`
    const { data, errors } = extractAndRepairToolJson(raw)
    expect(data?.tool).toBe('read_file')
    expect(errors.some((e) => e.includes('trailing'))).toBe(true)
  })

  it('detects TSX instead of tool JSON', () => {
    const raw = `import { useState } from 'react'
export default function App() {
  return <div>hello</div>
}`
    const { data, shape } = extractAndRepairToolJson(raw)
    expect(data).toBeNull()
    expect(shape.kind).toBe('tsx_code')
  })

  it('parses edit_file with escaped newlines in replace', () => {
    const raw = `{ "tool": "edit_file", "args": { "path": "src/App.tsx", "find": "a", "replace": "line1\\nline2", "summary": "x" } }`
    const { data } = extractAndRepairToolJson(raw)
    expect(data?.tool).toBe('edit_file')
    const args = data?.args as Record<string, unknown>
    expect(args.replace).toContain('line1')
  })

  it('finds balanced object with strings containing braces', () => {
    const text = `{ "find": "}", "tool": "done", "args": { "summary": "ok" } }`
    const end = findBalancedObjectEnd(text, 0)
    expect(end).toBe(text.length - 1)
  })

  it('classifies prose responses', () => {
    const shape = analyzeResponseShape('Here is the next step:\n\nHello')
    expect(shape.kind).toBe('prose')
  })
})
