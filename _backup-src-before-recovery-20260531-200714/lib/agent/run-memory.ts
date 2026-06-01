import type { RetryRecord, TaskMemory } from '@/types/agent-run'
import type { StructuredDiagnostic } from '@/types/agent-run'

export function createEmptyTaskMemory(): TaskMemory {
  return {
    successfulPatterns: [],
    rejectedFixes: [],
    architectureNotes: [],
    userPreferences: [],
    tsRepairLog: [],
  }
}

export function recordRetry(
  history: RetryRecord[],
  attempt: number,
  reason: string,
  diagnostics: StructuredDiagnostic[],
  rejectedFixSummary?: string
): RetryRecord[] {
  return [
    ...history,
    {
      attempt,
      reason,
      diagnostics,
      rejectedFixSummary,
      at: Date.now(),
    },
  ].slice(-10)
}

type TaskMemoryNoteField =
  | 'successfulPatterns'
  | 'rejectedFixes'
  | 'architectureNotes'
  | 'userPreferences'
  | 'tsRepairLog'

export function appendMemoryNote(memory: TaskMemory, field: TaskMemoryNoteField, note: string): TaskMemory {
  const trimmed = note.trim()
  if (!trimmed) return memory
  const list = [...(memory[field] ?? [])]
  if (list.includes(trimmed)) return memory
  return {
    ...memory,
    [field]: [...list, trimmed].slice(-15),
  }
}

export function buildReasoningSummary(
  objective: string,
  memory: TaskMemory,
  retryHistory: RetryRecord[],
  confidence: number
): string {
  const lines = [`Objective: ${objective.slice(0, 200)}`, `Confidence: ${confidence}/100`]

  if (memory.userPreferences.length) {
    lines.push(`Preferences: ${memory.userPreferences.slice(-3).join('; ')}`)
  }
  if (memory.rejectedFixes.length) {
    lines.push(`Avoid repeating: ${memory.rejectedFixes.slice(-3).join('; ')}`)
  }
  if (retryHistory.length) {
    const last = retryHistory[retryHistory.length - 1]
    lines.push(`Last retry: ${last.reason}`)
  }

  return lines.join('\n')
}

export function shouldAskUser(
  confidence: number,
  threshold: number,
  attempt: number,
  maxAttempts: number,
  options?: { forceLowConfidence?: boolean }
): boolean {
  if (options?.forceLowConfidence && confidence < 55) return true
  if (confidence < threshold) return true
  if (attempt >= maxAttempts) return true
  return false
}

/** Prefer continuing when confidence is solid in safe-auto mode. */
export function confidenceAllowsAutoContinue(confidence: number, mode: 'auto_safe' | 'full_auto' | 'review_first'): boolean {
  if (mode === 'full_auto') return confidence >= 35
  if (mode === 'auto_safe') return confidence >= 52
  return false
}
