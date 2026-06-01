import { describe, expect, it } from 'vitest'
import { appendRunGraphNode, isMonotonicRunGraph, latestRunGraphNode } from '@/lib/agent/run-graph'

describe('run-graph', () => {
  it('appends monotonic nodes', () => {
    const t0 = 1000
    let nodes = appendRunGraphNode(undefined, {
      kind: 'plan',
      label: 'Plan',
      status: 'done',
      at: t0,
    })
    nodes = appendRunGraphNode(nodes, {
      kind: 'edit',
      label: 'Edit App.tsx',
      status: 'running',
      at: t0 + 50,
    })
    expect(nodes).toHaveLength(2)
    expect(isMonotonicRunGraph(nodes)).toBe(true)
    expect(latestRunGraphNode(nodes, 'edit')?.label).toBe('Edit App.tsx')
  })
})
