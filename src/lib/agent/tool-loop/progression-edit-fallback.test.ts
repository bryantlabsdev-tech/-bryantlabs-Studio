import { describe, expect, it } from 'vitest'
import { buildStrictEditFilePrompt } from '@/lib/agent/tool-loop/progression-edit-fallback'

describe('buildStrictEditFilePrompt', () => {
  it('includes path and forbids read_file', () => {
    const prompt = buildStrictEditFilePrompt('src/App.tsx', 'body { margin: 0; }')
    expect(prompt).toContain('src/App.tsx')
    expect(prompt).toMatch(/Do NOT call read_file/i)
    expect(prompt).toContain('body { margin: 0; }')
  })
})
