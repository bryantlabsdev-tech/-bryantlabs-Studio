/** Cursor-style agent tool names */
export type AgentToolName =
  | 'read_file'
  | 'list_dir'
  | 'grep'
  | 'codebase_search'
  | 'edit_file'
  | 'run_terminal'
  | 'run_tests'
  | 'git_status'
  | 'git_diff'
  | 'read_diagnostics'
  | 'done'

export type AgentActivityPhase =
  | 'idle'
  | 'thinking'
  | 'editing'
  | 'running'
  | 'verifying'
  | 'preview_ready'

/** Live step lifecycle — Cursor-style */
export type ToolStepStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'retrying'

export interface ToolStepEditPreview {
  region?: string
  confidence?: number
  validationStatus?: 'pending' | 'checking' | 'passed' | 'failed'
}

export interface ToolLoopTurn {
  thought?: string
  tool: AgentToolName
  args?: Record<string, unknown>
  done?: boolean
}

import type { EditRetryMode } from '@/lib/agent/jsx-edit-strategy'
import type { EditStrategySnapshot } from '@/lib/agent/edit-recovery'
import type { AgentRunCompletionSummary } from '@/types/agent-run'

/** Live agent step — shown as expandable tool cards in composer */
export interface ComposerToolStep {
  id: string
  ts: number
  tool: AgentToolName
  /** Human label: "Reading App.tsx…" */
  summary: string
  status: ToolStepStatus
  filePath?: string
  command?: string
  patchSummary?: string
  /** Expandable body: command output, file preview, patch detail */
  body?: string
  /** Streaming terminal lines (append-only during run) */
  liveOutput?: string[]
  /** Edit-in-progress metadata */
  editPreview?: ToolStepEditPreview
  /** Trust UX — what happens next */
  nextHint?: string
  /** Why this step (model thought or system) */
  why?: string
  /** Status-only rows (verify, preview) — not a real tool invocation */
  isStatus?: boolean
  /** validation | decision | heartbeat | tool | status | parse_error | full_rewrite | rollback */
  stepKind?:
    | 'tool'
    | 'status'
    | 'validation'
    | 'decision'
    | 'heartbeat'
    | 'parse_error'
    | 'full_rewrite'
    | 'rollback'
    | 'completion_summary'
  /** Parse retry counter (single parse_error card) */
  parseAttempt?: number
  /** Active edit execution strategy (must match pipeline) */
  editStrategy?: EditRetryMode
  /** Internal retry state when debug mode enabled */
  retryDebug?: EditStrategySnapshot
  /** Completion summary card payload for stepKind=completion_summary */
  completion?: AgentRunCompletionSummary
}

export interface ToolLoopMessage {
  role: 'tool' | 'assistant'
  tool?: AgentToolName
  content: string
}
