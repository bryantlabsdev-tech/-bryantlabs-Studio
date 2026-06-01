import type { TerminalDiagnostic } from '@/types/workspace'
import { extractDiagnosticFilePath } from '@/lib/workspace/diagnostic-target'
import { parseTypeScriptDiagnosticsFromText } from '@/lib/agent/diagnostics/parse-typescript-output'

const TS_ERROR =
  /(?:error TS\d+|\[ERROR\]|✘|Failed to compile|Module not found|Cannot find module|ENOENT|SyntaxError|TypeError|ReferenceError|Failed to resolve import)/i

export function parseDiagnosticsFromLogs(
  lines: { ts: number; line: string }[],
  source: TerminalDiagnostic['source'] = 'dev-server'
): TerminalDiagnostic[] {
  const out: TerminalDiagnostic[] = []
  const seen = new Set<string>()

  const textBlob = lines.slice(-120).map((e) => e.line).join('\n')
  const tscParsed = parseTypeScriptDiagnosticsFromText(textBlob, source)
  if (tscParsed.length) {
    for (const d of tscParsed) {
      const key = `${d.file ?? ''}:${d.line ?? 0}:${d.tsCode ?? ''}:${d.message.slice(0, 80)}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        id: d.id,
        ts: lines[lines.length - 1]?.ts ?? Date.now(),
        severity: d.severity,
        message: d.message,
        raw: d.raw,
        filePath: d.file,
        line: d.line,
        column: d.column,
        source,
      })
    }
    return out.slice(-24)
  }

  for (const entry of lines.slice(-120)) {
    const text = entry.line.trim()
    if (!text || text.length < 8) continue
    if (!TS_ERROR.test(text) && !/error/i.test(text)) continue

    const located = extractDiagnosticFilePath(text)
    const key = `${located.filePath ?? ''}:${located.line ?? ''}:${text.slice(0, 80)}`
    if (seen.has(key)) continue
    seen.add(key)

    const id = `diag-${entry.ts}-${located.filePath ?? 'log'}-${located.line ?? 0}-${out.length}-${text.slice(0, 40).replace(/\W/g, '_')}`
    out.push({
      id,
      ts: entry.ts,
      severity: /warning/i.test(text) && !/error/i.test(text) ? 'warning' : 'error',
      message: text.length > 200 ? `${text.slice(0, 200)}…` : text,
      raw: text,
      filePath: located.filePath,
      line: located.line,
      column: located.column,
      source,
    })
  }

  return out.slice(-24)
}

export function buildFixInstruction(diag: TerminalDiagnostic): string {
  const located = extractDiagnosticFilePath(diag.raw || diag.message)
  const target = diag.filePath ?? located.filePath
  const line = diag.line ?? located.line
  const loc =
    target != null
      ? `Target file (edit ONLY this file): ${target}${line != null ? `:${line}` : ''}\n\n`
      : ''
  return `${loc}Fix this error. Do not change unrelated files.\n\n${diag.raw || diag.message}`
}
