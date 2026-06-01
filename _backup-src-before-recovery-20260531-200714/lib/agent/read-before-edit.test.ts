import { describe, expect, it } from 'vitest'
import { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'

describe('read-before-edit tracking', () => {
  it('tracks reads and plan file checklist', () => {
    const mem = new AgentWorkingMemory({ objective: 'test' })
    mem.initPlanFiles(['src/App.tsx', 'src/index.css'])
    expect(mem.getUnreadPlanFiles()).toEqual(['src/App.tsx', 'src/index.css'])

    mem.recordFileRead('src/App.tsx')
    expect(mem.hasReadFile('src/App.tsx')).toBe(true)
    expect(mem.getUnreadPlanFiles()).toEqual(['src/index.css'])

    const block = mem.buildPromptBlock()
    expect(block).toContain('src/index.css')
  })
})
