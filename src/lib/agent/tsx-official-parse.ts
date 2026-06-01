/**
 * Official TypeScript lexer/parser for TSX syntax validation.
 * Uses transpileModule diagnostics — not custom regex/stack heuristics.
 */
import * as ts from 'typescript'

export interface TsxParseDiagnostic {
  message: string
  line: number
  column: number
  code?: number
  length?: number
}

export interface OfficialTsxParseResult {
  ok: boolean
  parser: 'typescript'
  diagnostics: TsxParseDiagnostic[]
  /** Human-readable summary for UI */
  summary: string
}

function scriptKindForPath(filePath: string): ts.ScriptKind {
  const p = filePath.toLowerCase()
  if (p.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (p.endsWith('.ts')) return ts.ScriptKind.TS
  if (p.endsWith('.jsx')) return ts.ScriptKind.JSX
  return ts.ScriptKind.JS
}

function formatDiagnostic(d: ts.Diagnostic): TsxParseDiagnostic {
  const message = ts.flattenDiagnosticMessageText(d.messageText, '\n')
  if (d.file && d.start != null) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start)
    return {
      message,
      line: line + 1,
      column: character + 1,
      code: d.code,
      length: d.length,
    }
  }
  return { message, line: 1, column: 1, code: d.code }
}

/** Parse TS/TSX with the TypeScript compiler API (syntax only). */
export function parseTsxOfficial(path: string, content: string): OfficialTsxParseResult {
  const fileName = path.replace(/\\/g, '/') || 'file.tsx'

  const sf = ts.createSourceFile(
    fileName,
    content,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForPath(fileName)
  )

  const parseDiags =
    (
      sf as ts.SourceFile & {
        parseDiagnostics?: readonly ts.Diagnostic[]
      }
    ).parseDiagnostics ?? []

  const transpile = ts.transpileModule(content, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.Latest,
      module: ts.ModuleKind.ESNext,
    },
  })

  const all = [...parseDiags, ...(transpile.diagnostics ?? [])]
  const errors = all.filter((d) => d.category === ts.DiagnosticCategory.Error)

  const seen = new Set<string>()
  const unique = errors.filter((d) => {
    const key = `${d.code}:${d.start}:${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  if (unique.length === 0) {
    return {
      ok: true,
      parser: 'typescript',
      diagnostics: [],
      summary: 'Official TSX parser succeeded',
    }
  }

  const diagnostics = unique.map((d) => formatDiagnostic(d))
  const first = diagnostics[0]
  const summary = first
    ? `TypeScript parser error at ${first.line}:${first.column} — ${first.message}`
    : 'TypeScript parser reported syntax errors'

  return {
    ok: false,
    parser: 'typescript',
    diagnostics,
    summary,
  }
}

export function isTsxPath(path: string): boolean {
  return /\.(tsx|jsx)$/i.test(path)
}
