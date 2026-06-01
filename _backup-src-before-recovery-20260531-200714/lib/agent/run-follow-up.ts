import type { AgentRun } from '@/types/agent-run'
import type { RunApprovalMode } from '@/types/agent-run'

export interface FollowUpResumeInput {
  run: AgentRun
  followUpMessage: string
}

/** Prepare an existing run for continuation after failed_needs_user (preserves patches + memory). */
export function buildFollowUpResumeRun(input: FollowUpResumeInput): AgentRun {
  const { run, followUpMessage } = input
  const base = run.objective.split('\n\nUser follow-up:')[0].trim()
  const objective = `${base}\n\nUser follow-up:\n${followUpMessage.trim()}`

  return {
    ...run,
    objective,
    status: 'retrying',
    error: undefined,
    pendingApproval: undefined,
    completedAt: undefined,
    /** Re-evaluate requirements/profile for the new follow-up objective. */
    requirements: undefined,
    verifierProfileId: undefined,
    taskVerification: undefined,
    taskStatus: undefined,
    completionSummary: undefined,
    updatedAt: Date.now(),
  }
}

export function canResumeRunWithFollowUp(run: AgentRun | null): boolean {
  if (!run) return false
  return (
    run.status === 'failed_needs_user' ||
    run.status === 'verification_failed' ||
    run.status === 'completed_partial'
  )
}

export function followUpResumeApprovalMode(run: AgentRun): RunApprovalMode {
  return run.approvalMode
}
