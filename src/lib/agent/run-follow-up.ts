import type { AgentRun } from '@/types/agent-run'
import type { RunApprovalMode } from '@/types/agent-run'
import { createFreshDomainRunContext } from '@/lib/agent/app-intent'
import { parseEditConstraints } from '@/lib/agent/edit-constraints'
import { mergeProjectStateForFollowUpResume } from '@/lib/agent/run-project-state'

export interface FollowUpResumeInput {
  run: AgentRun
  followUpMessage: string
}

/** Prepare an existing run for continuation after failed_needs_user (preserves patches + memory). */
export function buildFollowUpResumeRun(input: FollowUpResumeInput): AgentRun {
  const { run, followUpMessage } = input
  const base = run.objective.split('\n\nUser follow-up:')[0].trim()
  const objective = `${base}\n\nUser follow-up:\n${followUpMessage.trim()}`

  const domainCtx = createFreshDomainRunContext(objective)
  const constraints = parseEditConstraints(objective)
  const projectState = mergeProjectStateForFollowUpResume(
    run.projectState,
    run,
    domainCtx,
    constraints
  )

  return {
    ...run,
    objective,
    status: 'retrying',
    error: undefined,
    pendingApproval: undefined,
    completedAt: undefined,
    completionSummary: undefined,
    /** Re-evaluate requirements for the follow-up slice of the objective. */
    requirements: undefined,
    verifierProfileId: domainCtx.profileId,
    /** Keep prior verification snapshot in projectState; clear active gate for re-run. */
    taskVerification: undefined,
    taskStatus: undefined,
    projectState: {
      ...projectState,
      constraintSummary: constraints.summary,
      lastDiagnostics: run.lastDiagnostics ?? projectState.lastDiagnostics,
    },
    updatedAt: Date.now(),
  }
}

export function canResumeRunWithFollowUp(run: AgentRun | null): boolean {
  if (!run) return false
  return (
    run.status === 'failed_needs_user' ||
    run.status === 'verification_failed' ||
    run.status === 'completed_partial' ||
    run.status === 'completed' ||
    run.status === 'preview_ready'
  )
}

export function followUpResumeApprovalMode(run: AgentRun): RunApprovalMode {
  return run.approvalMode
}
