/** Per-model tool-loop reliability metrics (local session). */

export interface ToolLoopTelemetrySnapshot {
  model: string
  totalTurns: number
  successfulParses: number
  parseFailures: number
  proseResponses: number
  tsxInsteadOfJson: number
  malformedToolArgs: number
  lastUpdated: number
}

const store = new Map<string, ToolLoopTelemetrySnapshot>()

function key(model: string): string {
  return model.trim().toLowerCase() || 'unknown'
}

function getOrCreate(model: string): ToolLoopTelemetrySnapshot {
  const k = key(model)
  let row = store.get(k)
  if (!row) {
    row = {
      model: model.trim() || 'unknown',
      totalTurns: 0,
      successfulParses: 0,
      parseFailures: 0,
      proseResponses: 0,
      tsxInsteadOfJson: 0,
      malformedToolArgs: 0,
      lastUpdated: Date.now(),
    }
    store.set(k, row)
  }
  return row
}

export function recordToolLoopTurn(
  model: string,
  event:
    | 'parse_ok'
    | 'parse_fail'
    | 'prose_response'
    | 'tsx_instead_of_json'
    | 'malformed_args'
): void {
  const row = getOrCreate(model)
  row.totalTurns += 1
  row.lastUpdated = Date.now()
  switch (event) {
    case 'parse_ok':
      row.successfulParses += 1
      break
    case 'parse_fail':
      row.parseFailures += 1
      break
    case 'prose_response':
      row.proseResponses += 1
      break
    case 'tsx_instead_of_json':
      row.tsxInsteadOfJson += 1
      break
    case 'malformed_args':
      row.malformedToolArgs += 1
      break
  }
}

export function getToolLoopTelemetry(model: string): ToolLoopTelemetrySnapshot {
  return { ...getOrCreate(model) }
}

export function getParseSuccessRate(model: string): number {
  const row = getOrCreate(model)
  const attempts = row.successfulParses + row.parseFailures
  if (attempts === 0) return 1
  return row.successfulParses / attempts
}

export function formatTelemetrySummary(model: string): string {
  const r = getOrCreate(model)
  const attempts = r.successfulParses + r.parseFailures
  if (attempts === 0) return 'No tool-loop turns recorded yet.'
  const pct = Math.round((r.successfulParses / attempts) * 100)
  return [
    `Model: ${r.model}`,
    `Tool JSON success: ${pct}% (${r.successfulParses}/${attempts})`,
    `Parse failures: ${r.parseFailures}`,
    `Prose instead of JSON: ${r.proseResponses}`,
    `TSX/code instead of JSON: ${r.tsxInsteadOfJson}`,
    `Malformed tool args: ${r.malformedToolArgs}`,
  ].join('\n')
}
