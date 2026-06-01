/** Monotonic run timeline nodes (plan → retrieve → edit → verify → outcome). */
export type RunGraphNodeKind =
  | 'plan'
  | 'retrieve'
  | 'edit'
  | 'verify'
  | 'outcome'
  | 'command'

export type RunGraphNodeStatus = 'running' | 'done' | 'failed' | 'skipped'

export interface RunGraphNode {
  id: string
  kind: RunGraphNodeKind
  label: string
  status: RunGraphNodeStatus
  at: number
  detail?: string
  meta?: Record<string, string | number | boolean>
}
