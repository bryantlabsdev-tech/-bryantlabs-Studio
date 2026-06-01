import { describe, it, expect } from 'vitest'
import {
  buildAgentProfileBlock,
  isAgentProfileGoalMissing,
  normalizeProjectProfile,
  parseBuildRulesFromText,
  seedCurrentGoalIfEmpty,
} from '@/lib/projects/agent-profile'
import { createProjectProfile } from '@/lib/projects'

describe('agent-profile', () => {
  it('normalizes legacy projects without new fields', () => {
    const legacy = {
      id: '1',
      name: 'cal7.0',
      slug: 'cal7-0',
      purpose: 'Calculator',
      techStack: 'React',
      currentStatus: '',
      importantNotes: '',
      commonCommands: '',
      environmentNotes: '',
      deploymentInfo: '',
      knownBugs: '',
      nextFeatures: '',
      memoryNotes: [],
      createdAt: 0,
      updatedAt: 0,
    } as unknown as import('@/types').ProjectProfile

    const p = normalizeProjectProfile(legacy)
    expect(p.currentGoal).toBe('Calculator')
    expect(p.buildRules.length).toBeGreaterThan(0)
  })

  it('builds profile block for agent', () => {
    const p = createProjectProfile('cal7.0', {
      projectType: 'Calculator App',
      currentGoal: 'Build a simple working calculator app',
      techStack: 'React + TypeScript + Vite',
    })
    const block = buildAgentProfileBlock(p)
    expect(block).toContain('Calculator App')
    expect(block).toContain('working calculator')
    expect(block).toContain('Build rules')
  })

  it('detects missing goal', () => {
    const p = createProjectProfile('Empty')
    expect(isAgentProfileGoalMissing(p)).toBe(true)
  })

  it('seeds goal only when empty', () => {
    const p = createProjectProfile('X')
    const seeded = seedCurrentGoalIfEmpty(p, 'Add dark mode toggle')
    expect(seeded?.currentGoal).toContain('dark mode')
    const again = seedCurrentGoalIfEmpty(seeded!, 'Other task')
    expect(again).toBeNull()
  })

  it('parses build rules from text', () => {
    expect(parseBuildRulesFromText('- Rule one\nRule two')).toEqual(['Rule one', 'Rule two'])
  })
})
