import type { AgentRun, RetryRecord, StructuredDiagnostic } from '@/types/agent-run'
import { formatDiagnosticsForPrompt } from '@/lib/workspace/structured-diagnostics'

const ACTIVE_STATUSES = new Set([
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
])

export const RUN_STUCK_MS = 4 * 60 * 1000
export const RUN_WALL_CLOCK_MS = 12 * 60 * 1000

export function normalizeErrorSignature(diags: StructuredDiagnostic[]): string {
  const parts = diags
    .filter((d) => d.severity === 'error')
    .slice(0, 3)
    .map((d) => `${d.file ?? ''}:${d.line ?? 0}:${d.message.slice(0, 60)}`)
  return parts.join('|') || 'no-errors'
}

export function isRepeatedErrorSignature(
  history: RetryRecord[],
  signature: string
): boolean {
  if (!signature || signature === 'no-errors') return false
  return history.some(
    (r) =>
      r.rejectedFixSummary === signature ||
      (r.rejectedFixSummary && r.rejectedFixSummary.includes(signature.slice(0, 40)))
  )
}

export function isRunStuck(run: AgentRun): boolean {
  if (!ACTIVE_STATUSES.has(run.status)) return false
  return Date.now() - run.updatedAt > RUN_STUCK_MS
}

export function isRunTimedOut(
  run: AgentRun,
  wallMs: number = RUN_WALL_CLOCK_MS
): boolean {
  return Date.now() - run.startedAt > wallMs
}

export function buildRunMemoryPrompt(
  run: AgentRun,
  extra?: string,
  opts?: { cloudRetry?: boolean }
): string {
  const lines: string[] = []
  const cloudRetry = opts?.cloudRetry === true

  if (extra?.trim()) {
    lines.push(extra.trim())
  }

  if (!cloudRetry && run.commandsRun.length) {
    lines.push(`Commands already run: ${[...new Set(run.commandsRun)].slice(-8).join(', ')}`)
  }
  if (run.appliedEdits.length) {
    lines.push(
      `Files already edited: ${[...new Set(run.appliedEdits)].slice(cloudRetry ? -3 : -10).join(', ')}`
    )
  }
  if (run.taskMemory.rejectedFixes.length) {
    lines.push(
      `Do NOT repeat: ${run.taskMemory.rejectedFixes.slice(cloudRetry ? -2 : -5).join('; ')}`
    )
  }
  if (run.retryHistory.length) {
    const last = run.retryHistory[run.retryHistory.length - 1]
    lines.push(`Last failure (attempt ${last.attempt}): ${last.reason.slice(0, cloudRetry ? 200 : 500)}`)
    if (last.diagnostics.length) {
      lines.push(formatDiagnosticsForPrompt(last.diagnostics, cloudRetry ? 2 : 4))
    }
  }

  if (!lines.length) return ''
  const header = cloudRetry
    ? 'RETRY SUMMARY (do not resend full logs):'
    : 'RUN MEMORY (do not repeat mistakes):'
  return `\n\n${header}\n${lines.join('\n')}`
}

export function getLastStreamAction(run: AgentRun): string | null {
  for (let i = run.streamLog.length - 1; i >= 0; i--) {
    const e = run.streamLog[i]
    if (e.type === 'action' || e.type === 'status') return e.message
  }
  return null
}

export function recordCommandInMemory(
  run: AgentRun,
  command: string
): string[] {
  const cmds = [...run.commandsRun]
  if (!cmds.includes(command)) cmds.push(command)
  return cmds
}
