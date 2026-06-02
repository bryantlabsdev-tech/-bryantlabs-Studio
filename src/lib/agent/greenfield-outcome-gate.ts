import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'
import type { RunTechnicalStatus } from '@/lib/agent/task-verification'

/** Heuristic checks that must not block a building, previewing app. */
export function isSoftVerificationCheckId(id: string): boolean {
  return (
    id.startsWith('preview_') ||
    id.startsWith('blueprint_') ||
    id.startsWith('no_stale_')
  )
}

/**
 * Greenfield runs must not complete until build + verification gates pass.
 * Cursor-style: observe outcome, repair, continue — not early exit.
 */
export function isGreenfieldOutcomeSatisfied(opts: {
  runStartedAsGreenfield: boolean
  technical: RunTechnicalStatus
  taskVerification: TaskVerificationResult
  changedFilesCount: number
}): boolean {
  if (!opts.runStartedAsGreenfield) {
    return opts.technical.buildPassed && opts.taskVerification.taskStatus !== 'failed'
  }

  if (opts.changedFilesCount === 0) return false
  if (!opts.technical.buildPassed) return false
  if (!opts.technical.diagnosticsClear) return false
  if (!opts.technical.previewRunning) return false

  const requiredFailed = opts.taskVerification.checks.filter(
    (c) => c.required && !c.passed && !c.verifierError
  )
  const hardFailed = requiredFailed.filter((c) => !isSoftVerificationCheckId(c.id))
  if (hardFailed.length > 0) return false
  // Soft-only failures (DOM heuristics, blueprint keywords, stale class names) do not
  // block greenfield completion when build + preview are healthy.
  if (requiredFailed.length > 0 && hardFailed.length === 0) return true

  const runtimeRequired = opts.taskVerification.checks.filter(
    (c) => c.required && c.id.startsWith('runtime_')
  )
  if (runtimeRequired.length > 0) {
    const runtimeFailed = runtimeRequired.filter((c) => !c.passed)
    if (runtimeFailed.length > 0) return false
  }

  return true
}

export function formatGreenfieldOutcomeGateLog(
  satisfied: boolean,
  reason?: string
): string {
  return `greenfieldOutcomeGate=${satisfied ? 'passed' : 'blocked'}${reason ? ` reason=${reason}` : ''}`
}
