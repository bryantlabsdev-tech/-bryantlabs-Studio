import type { AgentRun, StreamEntry } from '@/types/agent-run'
import type { AgentPatch } from '@/types/agent'
import type { ComposerToolStep } from '@/types/tool-loop'

export interface LiveRunLogFilters {
  showDecisions: boolean
  showFileEdits: boolean
  showCommands: boolean
  errorsOnly: boolean
}

export const DEFAULT_LIVE_RUN_LOG_FILTERS: LiveRunLogFilters = {
  showDecisions: true,
  showFileEdits: true,
  showCommands: true,
  errorsOnly: false,
}

function isDecisionStep(step: ComposerToolStep): boolean {
  return step.stepKind === 'decision' || step.stepKind === 'validation'
}

function isFileEditStep(step: ComposerToolStep): boolean {
  return (
    step.tool === 'edit_file' ||
    step.stepKind === 'full_rewrite' ||
    step.stepKind === 'rollback' ||
    Boolean(step.filePath && step.tool !== 'read_file')
  )
}

function isCommandStep(step: ComposerToolStep): boolean {
  return step.tool === 'run_terminal' || step.tool === 'run_tests' || Boolean(step.command)
}

function isErrorStep(step: ComposerToolStep): boolean {
  return step.status === 'failed' || step.stepKind === 'parse_error'
}

export function filterLiveRunToolSteps(
  steps: ComposerToolStep[],
  filters: LiveRunLogFilters
): ComposerToolStep[] {
  if (filters.errorsOnly) {
    return steps.filter(isErrorStep)
  }
  return steps.filter((step) => {
    if (!filters.showDecisions && isDecisionStep(step)) return false
    if (!filters.showFileEdits && isFileEditStep(step)) return false
    if (!filters.showCommands && isCommandStep(step)) return false
    return true
  })
}

function isErrorStreamEntry(entry: StreamEntry): boolean {
  if (entry.type === 'retry') return true
  const msg = entry.message.toLowerCase()
  return (
    entry.type === 'terminal' &&
    (msg.includes('error') || msg.includes('failed') || msg.includes('exit code'))
  )
}

export function filterLiveRunStreamLog(
  entries: StreamEntry[],
  filters: LiveRunLogFilters
): StreamEntry[] {
  if (!filters.errorsOnly) return entries
  return entries.filter(isErrorStreamEntry)
}

export function formatLiveRunLogText(input: {
  run: AgentRun | null
  toolSteps: ComposerToolStep[]
  patches: AgentPatch[]
  filters: LiveRunLogFilters
}): string {
  const lines: string[] = []
  lines.push('BLAI Live Run Log')
  lines.push('='.repeat(40))
  if (input.run) {
    lines.push(`Status: ${input.run.status}`)
    lines.push(`Objective: ${input.run.objective}`)
    lines.push('')
  }

  const steps = filterLiveRunToolSteps(input.toolSteps, input.filters)
  lines.push(`Tool steps (${steps.length})`)
  for (const s of steps) {
    lines.push(`[${s.status}] ${s.summary}`)
    if (s.filePath) lines.push(`  file: ${s.filePath}`)
    if (s.command) lines.push(`  cmd: ${s.command}`)
    if (s.body) lines.push(s.body.split('\n').map((l) => `  ${l}`).join('\n'))
    if (s.liveOutput?.length) {
      for (const l of s.liveOutput) lines.push(`  | ${l}`)
    }
    lines.push('')
  }

  const stream = filterLiveRunStreamLog(input.run?.streamLog ?? [], input.filters)
  if (stream.length) {
    lines.push('Stream log')
    for (const e of stream) {
      lines.push(`[${e.type}] ${e.message}`)
    }
    lines.push('')
  }

  if (!input.filters.errorsOnly && input.patches.length) {
    lines.push('Patches')
    for (const p of input.patches) {
      lines.push(`- ${p.path}: ${p.summary || p.reason || p.action}`)
    }
    lines.push('')
  }

  if (input.run?.error) {
    lines.push('Run error')
    lines.push(input.run.error)
  }

  const diagnostics = input.run?.lastDiagnostics?.filter((d) => d.severity === 'error') ?? []
  if (diagnostics.length) {
    lines.push('')
    lines.push('Diagnostics')
    for (const d of diagnostics) {
      const loc = d.file
        ? `${d.file}${d.line != null ? `:${d.line}` : ''}`
        : 'unknown'
      lines.push(`${loc}: ${d.message}`)
    }
  }

  return lines.join('\n').trimEnd()
}
