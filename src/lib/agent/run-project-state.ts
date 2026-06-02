/**
 * Durable project/run state across follow-up prompts within a session.
 */

import type { AgentRun, RunProjectState } from '@/types/agent-run'
import type { DomainRunContext } from '@/lib/agent/app-intent'
import type { EditConstraintPolicy } from '@/lib/agent/edit-constraints'

export type { RunProjectState }

export function createEmptyRunProjectState(
  domainCtx: DomainRunContext
): RunProjectState {
  return {
    productIntent: domainCtx.productIntent,
    appIntent: domainCtx.appIntent,
    changedFiles: [],
    createdFiles: [],
    lastDiagnostics: [],
    updatedAt: Date.now(),
  }
}

export function mergeRunProjectState(
  prev: RunProjectState | undefined,
  patch: Partial<RunProjectState>
): RunProjectState {
  const base = prev ?? {
    productIntent: patch.productIntent ?? 'app',
    appIntent: patch.appIntent ?? 'generic_react_app',
    changedFiles: [],
    createdFiles: [],
    lastDiagnostics: [],
    updatedAt: Date.now(),
  }
  const changed = new Set([...base.changedFiles, ...(patch.changedFiles ?? [])])
  const created = new Set([...base.createdFiles, ...(patch.createdFiles ?? [])])
  return {
    ...base,
    ...patch,
    changedFiles: [...changed],
    createdFiles: [...created],
    lastDiagnostics: patch.lastDiagnostics ?? base.lastDiagnostics,
    constraints: patch.constraints ?? base.constraints,
    updatedAt: Date.now(),
  }
}

export function snapshotProjectStateFromRun(
  run: Pick<
    AgentRun,
    | 'changedFiles'
    | 'lastDiagnostics'
    | 'taskStatus'
    | 'taskVerification'
  >,
  domainCtx: DomainRunContext,
  constraints?: EditConstraintPolicy
): RunProjectState {
  return {
    productIntent: domainCtx.productIntent,
    appIntent: domainCtx.appIntent,
    changedFiles: [...(run.changedFiles ?? [])],
    createdFiles: [],
    lastDiagnostics: [...(run.lastDiagnostics ?? [])],
    lastTaskStatus: run.taskStatus,
    lastVerification: run.taskVerification
      ? {
          taskStatus: run.taskVerification.taskStatus,
          missingRequired: run.taskVerification.missingRequired,
        }
      : undefined,
    constraints,
    constraintSummary: constraints?.summary,
    updatedAt: Date.now(),
  }
}

/** Merge prior session state when resuming with a follow-up (preserve files + errors). */
export function mergeProjectStateForFollowUpResume(
  prev: RunProjectState | undefined,
  run: AgentRun,
  domainCtx: DomainRunContext,
  constraints?: EditConstraintPolicy
): RunProjectState {
  const snap = snapshotProjectStateFromRun(run, domainCtx, constraints)
  if (!prev) return snap
  return mergeRunProjectState(prev, {
    ...snap,
    changedFiles: [...new Set([...prev.changedFiles, ...snap.changedFiles])],
    createdFiles: [...new Set([...prev.createdFiles, ...snap.createdFiles])],
    lastDiagnostics:
      snap.lastDiagnostics.length > 0 ? snap.lastDiagnostics : prev.lastDiagnostics,
    constraints: constraints ?? prev.constraints,
  })
}

export function formatRunProjectStateLog(state: RunProjectState): string {
  return (
    `projectState files=${state.changedFiles.length} ` +
    `diagnostics=${state.lastDiagnostics.length} ` +
    `constraints=${state.constraints ? 'yes' : 'no'}`
  )
}
