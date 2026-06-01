import type { TerminalDiagnostic } from '@/types/workspace'
import type { StructuredDiagnostic } from '@/types/agent-run'
import { parseDiagnosticsFromLogs } from '@/lib/workspace/diagnostics'

export type { StructuredDiagnostic } from '@/types/agent-run'

const LIKELY_FIX: { test: RegExp; fix: string }[] = [
  { test: /cannot find module|module not found/i, fix: 'Add missing import or install package' },
  { test: /TS\d+.*is not assignable/i, fix: 'Align types or add narrowing' },
  { test: /TS\d+.*does not exist/i, fix: 'Define export or fix import path' },
  { test: /TS\d+.*implicit.*any/i, fix: 'Add explicit types' },
  { test: /failed to compile/i, fix: 'Fix compile errors in listed files' },
  { test: /eslint/i, fix: 'Run eslint --fix or address rule violations' },
  { test: /syntaxerror/i, fix: 'Fix syntax at indicated line' },
  { test: /referenceerror|typeerror/i, fix: 'Fix runtime null/undefined or wrong API usage' },
  { test: /next\.js|next\/document/i, fix: 'Check Next.js app router vs pages conventions' },
  { test: /vite.*error/i, fix: 'Check Vite config and import paths' },
]

function inferLikelyFix(message: string): string | undefined {
  for (const { test, fix } of LIKELY_FIX) {
    if (test.test(message)) return fix
  }
  return undefined
}

export function toStructuredDiagnostic(d: TerminalDiagnostic): StructuredDiagnostic {
  const tsCode = d.raw?.match(/\b(TS\d+)\b/i)?.[1]?.toUpperCase()
  return {
    id: d.id,
    file: d.filePath,
    line: d.line,
    column: d.column,
    tsCode,
    severity: d.severity,
    message: d.message,
    source: d.source === 'terminal' ? 'terminal' : 'dev-server',
    likelyFix: inferLikelyFix(d.message) ?? inferLikelyFix(d.raw ?? ''),
    raw: d.raw,
  }
}

export function parseStructuredDiagnostics(
  lines: { ts: number; line: string }[],
  source: StructuredDiagnostic['source'] = 'dev-server'
): StructuredDiagnostic[] {
  const mapped = source === 'dev-server' || source === 'terminal'
    ? parseDiagnosticsFromLogs(lines, source === 'terminal' ? 'terminal' : 'dev-server')
    : []
  return mapped.map(toStructuredDiagnostic)
}

export function diagnosticsFromTerminalText(
  text: string,
  source: StructuredDiagnostic['source'] = 'build'
): StructuredDiagnostic[] {
  const lines = text.split('\n').filter(Boolean).map((line, i) => ({
    ts: Date.now() + i,
    line,
  }))
  return parseStructuredDiagnostics(lines, source === 'build' ? 'dev-server' : source)
}

export function hasBlockingErrors(diags: StructuredDiagnostic[]): boolean {
  return diags.some((d) => d.severity === 'error')
}

export function formatDiagnosticsForPrompt(diags: StructuredDiagnostic[], max = 8): string {
  if (!diags.length) return 'No errors detected.'
  return diags
    .slice(-max)
    .map((d) => {
      const loc = d.file ? `${d.file}${d.line ? `:${d.line}` : ''}${d.column ? `:${d.column}` : ''}` : ''
      const code = d.tsCode ? `[${d.tsCode}] ` : ''
      return `- [${d.severity}] ${loc ? `${loc}: ` : ''}${code}${d.message.slice(0, 120)}${d.likelyFix ? ` → ${d.likelyFix}` : ''}`
    })
    .join('\n')
}
