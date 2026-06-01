import type { AgentRunStatus } from '@/types/agent-run'
import type { ComposerPhase } from '@/types/composer'

/** Run has finished (success, partial, failed, or waiting only for a new user message). */
export const TERMINAL_RUN_STATUSES: ReadonlySet<AgentRunStatus> = new Set([
  'completed',
  'completed_partial',
  'verification_failed',
  'failed',
  'failed_needs_user',
  'failed_no_edits',
  'failed_no_full_content',
  'partial_applied',
  'cancelled',
])

/** Run is actively executing (not terminal, not idle). */
export const ACTIVE_RUN_STATUSES: ReadonlySet<AgentRunStatus> = new Set([
  'planning',
  'reading_files',
  'editing',
  'applying',
  'installing',
  'starting_server',
  'running',
  'verifying',
  'fixing_errors',
  'retrying',
  'waiting_user',
  'preview_ready',
  'paused',
])

export function isTerminalRunStatus(status: AgentRunStatus | undefined): boolean {
  if (!status) return false
  return TERMINAL_RUN_STATUSES.has(status)
}

export function isActiveAutonomousRun(status: AgentRunStatus | undefined): boolean {
  if (!status || status === 'idle') return false
  return !TERMINAL_RUN_STATUSES.has(status)
}

/** Composer phase derived from engine run status (single source of truth). */
export const RUN_STATUS_TO_COMPOSER_PHASE: Record<AgentRunStatus, ComposerPhase> = {
  idle: 'done',
  planning: 'running',
  reading_files: 'running',
  editing: 'running',
  applying: 'running',
  installing: 'running',
  starting_server: 'running',
  running: 'verifying',
  verifying: 'verifying',
  fixing_errors: 'running',
  retrying: 'running',
  waiting_user: 'review',
  preview_ready: 'done',
  completed: 'done',
  completed_partial: 'done',
  verification_failed: 'error',
  failed: 'error',
  failed_needs_user: 'error',
  failed_no_edits: 'error',
  failed_no_full_content: 'error',
  partial_applied: 'error',
  cancelled: 'cancelled',
  paused: 'running',
}

export function composerPhaseForRunStatus(status: AgentRunStatus): ComposerPhase {
  return RUN_STATUS_TO_COMPOSER_PHASE[status] ?? 'running'
}

/** Clears in-flight composer flags when the run reaches a terminal state. */
export function shouldClearComposerActivityFlags(status: AgentRunStatus): boolean {
  return TERMINAL_RUN_STATUSES.has(status)
}

/**
 * Normalize non-terminal status after the main loop exits (e.g. max attempts exhausted).
 */
export function normalizeRunStatusAfterLoopExit(
  status: AgentRunStatus,
  attemptCount: number,
  maxAttempts: number
): { status: AgentRunStatus; error?: string } {
  if (TERMINAL_RUN_STATUSES.has(status)) {
    return { status }
  }

  if (attemptCount >= maxAttempts) {
    return {
      status: 'failed_needs_user',
      error: `Stopped after ${maxAttempts} attempt(s) without completing. Send a follow-up to continue.`,
    }
  }

  if (status === 'retrying' || status === 'verifying' || status === 'preview_ready') {
    return {
      status: 'failed_needs_user',
      error: `Run ended while ${status.replace(/_/g, ' ')}. Send a follow-up to continue.`,
    }
  }

  if (status === 'waiting_user') {
    return { status }
  }

  return {
    status: 'failed_needs_user',
    error: `Run ended unexpectedly (${status}).`,
  }
}
