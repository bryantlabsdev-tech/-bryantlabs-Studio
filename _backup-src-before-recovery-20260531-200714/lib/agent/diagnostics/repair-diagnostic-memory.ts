import type { RepairStrategyLevel } from '@/lib/agent/diagnostics/typescript-repair-strategy'
import type { TaskMemory } from '@/types/agent-run'

const LOG_PREFIX = 'ts-repair|'

export interface RepairAttemptRecord {
  signature: string
  strategy: RepairStrategyLevel
  failed: boolean
  at: number
}

function parseLogEntry(entry: string): RepairAttemptRecord | null {
  if (!entry.startsWith(LOG_PREFIX)) return null
  const parts = entry.slice(LOG_PREFIX.length).split('|')
  if (parts.length < 4) return null
  const [signature, strategy, failed, at] = parts
  if (!signature || !strategy) return null
  return {
    signature,
    strategy: strategy as RepairStrategyLevel,
    failed: failed === '1',
    at: Number(at) || 0,
  }
}

export function recordTsRepairAttempt(
  memory: TaskMemory,
  signature: string,
  strategy: RepairStrategyLevel,
  failed: boolean
): TaskMemory {
  const entry = `${LOG_PREFIX}${signature}|${strategy}|${failed ? '1' : '0'}|${Date.now()}`
  const log = [...(memory.tsRepairLog ?? []), entry].slice(-24)
  return { ...memory, tsRepairLog: log }
}

export function getTsRepairAttempts(memory: TaskMemory): RepairAttemptRecord[] {
  return (memory.tsRepairLog ?? [])
    .map(parseLogEntry)
    .filter((r): r is RepairAttemptRecord => r != null)
}

export function countFailedAttemptsForSignature(
  memory: TaskMemory,
  signature: string,
  strategy?: RepairStrategyLevel
): number {
  return getTsRepairAttempts(memory).filter(
    (a) => a.signature === signature && a.failed && (!strategy || a.strategy === strategy)
  ).length
}

/** True when this exact TS error signature already failed twice. */
export function isRepeatedTsErrorSignature(
  memory: TaskMemory,
  signature: string
): boolean {
  return countFailedAttemptsForSignature(memory, signature) >= 2
}

/**
 * Escalate repair strategy when the same error repeats.
 * full_regeneration → targeted_patch → minimal_safe → stop
 */
export function isRegenerationProhibited(memory: TaskMemory): boolean {
  return memory.regenerationProhibited === true
}

const OUTCOME_PREFIX = 'ts-outcome|'

export function recordRepairOutcome(
  memory: TaskMemory,
  opts: {
    signature: string
    strategy: RepairStrategyLevel
    beforeErrorCount: number
    afterErrorCount: number
  }
): TaskMemory {
  const entry = `${OUTCOME_PREFIX}${opts.signature}|${opts.strategy}|${opts.beforeErrorCount}|${opts.afterErrorCount}|${Date.now()}`
  const log = [...(memory.tsRepairLog ?? []), entry].slice(-24)
  let next: TaskMemory = { ...memory, tsRepairLog: log }

  if (
    opts.strategy === 'full_regeneration' &&
    opts.afterErrorCount > opts.beforeErrorCount &&
    opts.beforeErrorCount > 0
  ) {
    next = { ...next, regenerationProhibited: true }
  }

  return next
}

export function getNextRepairStrategy(opts: {
  memory: TaskMemory
  signature: string
  current: RepairStrategyLevel
  /** When true, never return full_regeneration. */
  blockRegeneration?: boolean
}): RepairStrategyLevel | 'stop' {
  const { memory, signature, current } = opts

  if (opts.blockRegeneration || isRegenerationProhibited(memory)) {
    if (current === 'full_regeneration') return 'targeted_patch'
  }

  const failedFull = countFailedAttemptsForSignature(memory, signature, 'full_regeneration')
  const failedPatch = countFailedAttemptsForSignature(memory, signature, 'targeted_patch')
  const failedMinimal = countFailedAttemptsForSignature(memory, signature, 'minimal_safe')

  if (isRepeatedTsErrorSignature(memory, signature)) {
    if (current === 'full_regeneration' || failedFull >= 1 || opts.blockRegeneration) {
      if (failedPatch < 2) return 'targeted_patch'
      if (failedMinimal < 1) return 'minimal_safe'
      return 'stop'
    }
    if (current === 'targeted_patch' && failedPatch >= 2) {
      return failedMinimal >= 1 ? 'stop' : 'minimal_safe'
    }
  }

  if (current === 'full_regeneration' && (failedFull >= 1 || opts.blockRegeneration)) {
    return 'targeted_patch'
  }
  return current
}

function getRepairOutcomes(memory: TaskMemory): Array<{
  signature: string
  strategy: RepairStrategyLevel
  before: number
  after: number
}> {
  return (memory.tsRepairLog ?? [])
    .filter((e) => e.startsWith(OUTCOME_PREFIX))
    .map((e) => {
      const p = e.slice(OUTCOME_PREFIX.length).split('|')
      return {
        signature: p[0] ?? '',
        strategy: (p[1] ?? 'targeted_patch') as RepairStrategyLevel,
        before: Number(p[2]) || 0,
        after: Number(p[3]) || 0,
      }
    })
    .slice(-6)
}

export function buildDiagnosticMemoryPrompt(memory: TaskMemory): string {
  const attempts = getTsRepairAttempts(memory).slice(-6)
  const outcomes = getRepairOutcomes(memory)
  const lines: string[] = []

  if (memory.regenerationProhibited) {
    lines.push('- Full file regeneration is PROHIBITED for the rest of this run.')
  }

  for (const a of attempts) {
    lines.push(
      `- ${a.strategy} on ${a.signature.slice(0, 60)}${a.failed ? ' (failed)' : ' (ok)'}`
    )
  }

  for (const o of outcomes) {
    if (o.strategy === 'full_regeneration' && o.after > o.before) {
      lines.push(
        `- Regeneration worsened errors (${o.before} → ${o.after}) — use targeted patch only.`
      )
    }
  }

  if (!lines.length) return ''
  return `\n\nTS REPAIR MEMORY (do not repeat failed strategies):\n${lines.join('\n')}`
}
