import { describe, expect, it } from 'vitest'
import {
  extractFencedJsonBlocks,
  extractFirstJsonObject,
  findBalancedObjectEnd,
} from '@/lib/agent/json-extract'

describe('extractFirstJsonObject', () => {
  it('extracts object after prose', () => {
    const raw = `Here is the plan:
{"summary":"Add counter","steps":[{"order":1,"title":"Edit","description":"x","files":[]}]}`
    const { data, notes } = extractFirstJsonObject<{ summary: string }>(raw)
    expect(data?.summary).toBe('Add counter')
    expect(notes.some((n) => n.includes('prose') || n.includes('Stripped'))).toBe(true)
  })

  it('supports fenced json blocks', () => {
    const raw = `Sure!

\`\`\`json
{ "summary": "ok", "steps": [] }
\`\`\`

Let me know if you need changes.`
    const blocks = extractFencedJsonBlocks(raw)
    expect(blocks.length).toBe(1)
    const { data } = extractFirstJsonObject<{ summary: string }>(raw)
    expect(data?.summary).toBe('ok')
  })

  it('repairs trailing commas with repair pass', () => {
    const raw = `{ "summary": "x", "steps": [], }`
    const without = extractFirstJsonObject(raw, { repair: false })
    const withRepair = extractFirstJsonObject(raw, { repair: true })
    expect(without.data).toBeNull()
    expect(withRepair.data).toEqual({ summary: 'x', steps: [] })
    expect(withRepair.repaired).toBe(true)
  })

  it('closes partial objects when repair enabled', () => {
    const raw = `{ "summary": "partial", "steps": [`
    const { data, notes } = extractFirstJsonObject(raw, { repair: true })
    expect(data).toBeTruthy()
    expect(notes.some((n) => n.includes('truncated') || n.includes('Closed'))).toBe(true)
  })

  it('finds balanced braces inside strings', () => {
    const text = `{ "summary": "}", "steps": [] }`
    const end = findBalancedObjectEnd(text, 0)
    expect(end).toBe(text.length - 1)
  })
})
