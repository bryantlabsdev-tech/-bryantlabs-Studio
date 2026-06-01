import { getActiveTierConfig } from '@/store/usePerformanceStore'
import { getToolLoopTelemetry } from '@/lib/agent/tool-loop/tool-loop-telemetry'

export interface RunTelemetrySnapshot {
  runId: string
  model: string
  tier: string
  outcomeRetries: number
  editAttempts: number
  parseFailures: number
  outcomeFailures: number
  lastStrategy?: string
  recordedAt: number
}

const byRun = new Map<string, RunTelemetrySnapshot>()

export function initRunTelemetry(runId: string, model: string): RunTelemetrySnapshot {
  const row: RunTelemetrySnapshot = {
    runId,
    model,
    tier: getActiveTierConfig().tier,
    outcomeRetries: 0,
    editAttempts: 0,
    parseFailures: 0,
    outcomeFailures: 0,
    recordedAt: Date.now(),
  }
  byRun.set(runId, row)
  return row
}

export function getRunTelemetry(runId: string): RunTelemetrySnapshot | undefined {
  const row = byRun.get(runId)
  return row ? { ...row } : undefined
}

export function recordRunTelemetry(
  runId: string,
  partial: Partial<Omit<RunTelemetrySnapshot, 'runId' | 'recordedAt'>>
): void {
  const row = byRun.get(runId)
  if (!row) return
  Object.assign(row, partial, { recordedAt: Date.now() })
}

export function mergeToolLoopTelemetryIntoRun(runId: string, model: string): void {
  const tool = getToolLoopTelemetry(model)
  recordRunTelemetry(runId, {
    parseFailures: tool.parseFailures,
  })
}

export function formatRunTelemetrySummary(runId: string): string {
  const row = byRun.get(runId)
  if (!row) return ''
  const tool = getToolLoopTelemetry(row.model)
  const parseRate =
    tool.successfulParses + tool.parseFailures > 0
      ? Math.round((tool.successfulParses / (tool.successfulParses + tool.parseFailures)) * 100)
      : 100
  return [
    `Run telemetry (${row.tier} tier, ${row.model}):`,
    `- Edit attempts: ${row.editAttempts}`,
    `- Outcome retries: ${row.outcomeRetries}`,
    `- Tool JSON parse success: ~${parseRate}%`,
    `- Parse failures this session: ${tool.parseFailures}`,
    row.lastStrategy ? `- Last strategy: ${row.lastStrategy}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}
