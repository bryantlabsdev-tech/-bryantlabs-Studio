import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'
import type { RunTechnicalStatus } from '@/lib/agent/task-verification'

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
  if (requiredFailed.length > 0) return false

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
