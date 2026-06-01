import { describe, it, expect } from 'vitest'
import {
  buildFocusedVerificationCommands,
  formatVerificationProgressLabel,
} from '@/lib/agent/focused-verification'
import type { AgentPatch } from '@/types/agent'

function patch(path: string): AgentPatch {
  return {
    id: '1',
    path,
    action: 'update',
    summary: 'x',
    reason: 'x',
    kind: 'find_replace',
    content: '',
    uncertain: false,
    beforeContent: null,
  }
}

describe('focused-verification', () => {
  it('prefers tsc then build for TS patches', () => {
    const cmds = buildFocusedVerificationCommands({
      patches: [patch('src/App.tsx')],
      includeFullBuild: true,
    })
    expect(cmds[0]).toContain('tsc')
    expect(cmds[1]).toContain('build')
  })

  it('skips full build when disabled', () => {
    const cmds = buildFocusedVerificationCommands({
      patches: [patch('src/App.tsx')],
      includeFullBuild: false,
    })
    expect(cmds).toEqual(['npx tsc --noEmit'])
  })

  it('formats progress labels', () => {
    expect(formatVerificationProgressLabel('npx tsc --noEmit')).toContain('TypeScript')
  })
})
