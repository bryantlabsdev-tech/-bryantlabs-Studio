import type { AgentPatch } from '@/types/agent'
import type { StructuredDiagnostic } from '@/types/agent-run'

export type ComposerPhase =
  | 'idle'
  | 'running'
  | 'review'
  | 'applying'
  | 'verifying'
  | 'done'
  | 'error'
  | 'cancelled'

export type ComposerTimelineStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface ComposerTimelineStep {
  id: string
  label: string
  status: ComposerTimelineStatus
  detail?: string
}

export type ComposerFileStatus =
  | 'reading'
  | 'selected'
  | 'editing'
  | 'modified'
  | 'verified'
  | 'error'
  | 'rejected'

export interface ComposerFileActivity {
  path: string
  fileName: string
  reason: string
  status: ComposerFileStatus
}

export interface ComposerDraftPatch {
  patch: AgentPatch
  /** Partial content while streaming reveal animation */
  revealProgress: number
}

export interface ComposerVerificationResult {
  ok: boolean
  diagnostics: StructuredDiagnostic[]
  message: string
}
