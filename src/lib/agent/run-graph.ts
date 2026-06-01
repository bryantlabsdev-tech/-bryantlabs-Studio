import { generateId } from '@/lib/utils'
import type { RunGraphNode, RunGraphNodeKind } from '@/types/run-graph'

export type { RunGraphNode, RunGraphNodeKind, RunGraphNodeStatus } from '@/types/run-graph'

const MAX_NODES = 80

export function appendRunGraphNode(
  nodes: RunGraphNode[] | undefined,
  partial: Omit<RunGraphNode, 'id' | 'at'> & { id?: string; at?: number }
): RunGraphNode[] {
  const next: RunGraphNode = {
    id: partial.id ?? generateId(),
    at: partial.at ?? Date.now(),
    kind: partial.kind,
    label: partial.label,
    status: partial.status,
    detail: partial.detail,
    meta: partial.meta,
  }
  const merged = [...(nodes ?? []), next]
  return merged.length > MAX_NODES ? merged.slice(-MAX_NODES) : merged
}

/** Nodes must be non-decreasing by `at` (monotonic timeline). */
export function isMonotonicRunGraph(nodes: RunGraphNode[]): boolean {
  for (let i = 1; i < nodes.length; i++) {
    if (nodes[i].at < nodes[i - 1].at) return false
  }
  return true
}

export function latestRunGraphNode(
  nodes: RunGraphNode[] | undefined,
  kind?: RunGraphNodeKind
): RunGraphNode | undefined {
  if (!nodes?.length) return undefined
  const filtered = kind ? nodes.filter((n) => n.kind === kind) : nodes
  return filtered[filtered.length - 1]
}
