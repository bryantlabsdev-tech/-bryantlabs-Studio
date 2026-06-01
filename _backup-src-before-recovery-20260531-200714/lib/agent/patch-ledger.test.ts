import { describe, expect, it } from 'vitest'
import type { AgentPatch } from '@/types/agent'
import { buildPatchLedger } from '@/lib/agent/patch-ledger'

function patch(id: string): AgentPatch {
  return {
    id,
    path: `src/${id}.tsx`,
    action: 'update',
    content: 'x',
    summary: 's',
    reason: 'r',
    kind: 'full_file',
    uncertain: false,
    beforeContent: '',
  }
}

describe('patch-ledger', () => {
  it('pending excludes applied and rejected', () => {
    const ledger = buildPatchLedger({
      sessionPatches: [patch('a'), patch('b')],
      runPatches: [patch('c')],
      appliedIds: ['a'],
      rejectedIds: ['b'],
    })
    expect(ledger.all).toHaveLength(3)
    expect(ledger.pending.map((p) => p.id)).toEqual(['c'])
  })
})
