import type { StructuredDiagnostic } from '@/types/agent-run'
import { generateId } from '@/lib/utils'
import { extractDiagnosticFilePath } from '@/lib/workspace/diagnostic-target'

/** `src/App.tsx(10,5): error TS7006: ...` or `src/App.tsx:10:5 - error TS7006: ...` */
const TSC_PRIMARY =
  /^(.+?)(?:\((\d+),(\d+)\)|:(\d+):(\d+))\s*[-:]\s*error\s+(TS\d+):\s*(.+)$/i

/** `error TS7006: ...` on its own line (file from previous context) */
const TSC_BARE = /^error\s+(TS\d+):\s*(.+)$/i

const PARAM_NAME = /Parameter\s+['`](\w+)['`]/i
const SYMBOL_NAME = /['`](\w+)['`]\s+is possibly\s+'undefined'/i
const DUPLICATE = /(?:\b(\w+)\b)\s+has already been declared|Duplicate identifier\s+['`](\w+)['`]/i

export interface ParsedTsLine {
  file?: string
  line?: number
  column?: number
  tsCode?: string
  message: string
  raw: string
  severity: 'error' | 'warning'
}

function normalizeFilePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').trim()
}

function parseOneLine(text: string, contextFile?: string): ParsedTsLine | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length < 10) return null

  if (/Could not resolve the path\s+['"]/.test(trimmed)) return null

  const primary = trimmed.match(TSC_PRIMARY)
  if (primary) {
    const file = normalizeFilePath(primary[1].trim())
    const line = Number(primary[2] ?? primary[4])
    const column = Number(primary[3] ?? primary[5])
    const tsCode = primary[6].toUpperCase()
    const message = primary[7].trim()
    return {
      file,
      line: Number.isFinite(line) ? line : undefined,
      column: Number.isFinite(column) ? column : undefined,
      tsCode,
      message,
      raw: trimmed,
      severity: 'error',
    }
  }

  const bare = trimmed.match(TSC_BARE)
  if (bare) {
    return {
      file: contextFile,
      tsCode: bare[1].toUpperCase(),
      message: bare[2].trim(),
      raw: trimmed,
      severity: 'error',
    }
  }

  if (!/error/i.test(trimmed) && !/TS\d+/i.test(trimmed)) return null

  if (!TSC_BARE.test(trimmed) && !/\bTS\d+:/i.test(trimmed)) return null

  const located = extractDiagnosticFilePath(trimmed)
  const tsInMsg = trimmed.match(/\b(TS\d+)\b/i)
  const file = located.filePath ? normalizeFilePath(located.filePath) : contextFile

  let message = trimmed
  const afterTs = trimmed.match(/TS\d+:\s*(.+)$/i)
  if (afterTs) message = afterTs[1].trim()

  return {
    file,
    line: located.line,
    column: located.column,
    tsCode: tsInMsg?.[1]?.toUpperCase(),
    message,
    raw: trimmed,
    severity: /warning/i.test(trimmed) && !/error/i.test(trimmed) ? 'warning' : 'error',
  }
}

export function parseTypeScriptDiagnosticsFromText(
  text: string,
  source: StructuredDiagnostic['source'] = 'build'
): StructuredDiagnostic[] {
  const lines = text.split('\n')
  const out: StructuredDiagnostic[] = []
  const seen = new Set<string>()
  let contextFile: string | undefined

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const parsed = parseOneLine(line, contextFile)
    if (!parsed) continue

    if (parsed.file) contextFile = parsed.file

    const key = `${parsed.file ?? ''}:${parsed.line ?? 0}:${parsed.tsCode ?? ''}:${parsed.message.slice(0, 80)}`
    if (seen.has(key)) continue
    seen.add(key)

    const param = parsed.message.match(PARAM_NAME)
    const symbol = parsed.message.match(SYMBOL_NAME)
    const dup = parsed.message.match(DUPLICATE)
    const symbolName = dup?.[1] ?? dup?.[2] ?? symbol?.[1]

    let likelyFix: string | undefined
    if (parsed.tsCode === 'TS7006' || /implicit.*any/i.test(parsed.message)) {
      likelyFix = param
        ? `Add type to parameter '${param[1]}' (e.g. string or number)`
        : 'Add explicit parameter types'
    } else if (parsed.tsCode === 'TS18048' || /possibly\s+'undefined'/i.test(parsed.message)) {
      likelyFix = symbolName
        ? `Guard '${symbolName}' (optional chain, ?? fallback, or if-check)`
        : 'Add undefined guard or default value'
    } else if (/already been declared|Duplicate identifier/i.test(parsed.message)) {
      likelyFix = symbolName
        ? `Remove duplicate declaration of '${symbolName}' (keep one App / one export default)`
        : 'Remove duplicate function, import, or export'
    }

    out.push({
      id: `ts-${generateId()}`,
      file: parsed.file,
      line: parsed.line,
      column: parsed.column,
      tsCode: parsed.tsCode,
      severity: parsed.severity,
      message: parsed.message,
      source,
      likelyFix,
      raw: parsed.raw,
    })
  }

  return out.slice(-32)
}

export function mergeStructuredDiagnostics(
  ...groups: StructuredDiagnostic[][]
): StructuredDiagnostic[] {
  const map = new Map<string, StructuredDiagnostic>()
  for (const group of groups) {
    for (const d of group) {
      const key = `${d.file ?? ''}:${d.line ?? 0}:${d.tsCode ?? ''}:${d.message.slice(0, 100)}`
      const prev = map.get(key)
      if (!prev || (d.tsCode && !prev.tsCode)) {
        map.set(key, d)
      }
    }
  }
  return [...map.values()]
}

/** Prefer tsc-parsed diagnostics over vague log lines. */
export function enrichDiagnosticsFromCommandOutput(
  existing: StructuredDiagnostic[],
  commandOutput: string | undefined,
  source: StructuredDiagnostic['source'] = 'build'
): StructuredDiagnostic[] {
  if (!commandOutput?.trim()) return existing
  const fromTsc = parseTypeScriptDiagnosticsFromText(commandOutput, source)
  if (!fromTsc.length) return existing
  const vague = existing.filter((d) => !d.tsCode && d.message.length > 120)
  const keep = existing.filter((d) => !vague.includes(d))
  return mergeStructuredDiagnostics(keep, fromTsc)
}
