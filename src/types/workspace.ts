export type AiActionType =
  | 'inline-prompt'
  | 'inline-accept'
  | 'inline-reject'
  | 'file-save'
  | 'patch-generate'
  | 'patch-apply'
  | 'terminal-fix'

export type AiActionStatus = 'pending' | 'accepted' | 'rejected'

export interface AiActionRecord {
  id: string
  ts: number
  type: AiActionType
  status: AiActionStatus
  prompt?: string
  filePath?: string
  summary: string
  /** Full file content before change (for undo) */
  snapshotBefore?: string
  snapshotAfter?: string
}

export interface TerminalDiagnostic {
  id: string
  ts: number
  severity: 'error' | 'warning'
  message: string
  raw: string
  /** Guessed from path in message */
  filePath?: string
  line?: number
  column?: number
  source: 'dev-server' | 'terminal'
}

export interface WorkspacePersistedData {
  memoryNotes: string[]
  actions: AiActionRecord[]
  recentEdits: { path: string; ts: number }[]
}
