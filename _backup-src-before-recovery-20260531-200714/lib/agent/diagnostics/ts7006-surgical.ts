import type { StructuredDiagnostic } from '@/types/agent-run'

const PARAM_IMPLICIT = /Parameter\s+'(\w+)'\s+implicitly has an 'any' type/i
const TS7006_OBJECTIVE_LINE =
  /-?\s*(\S+):(\d+)\s+\[TS7006\]\s+(.+?)(?:\n|$)/g

export interface Ts7006DiagRef {
  line?: number
  message: string
  parameterName?: string
  file?: string
}

export interface Ts7006LineEdit {
  line: number
  parameterName: string
  find: string
  replace: string
}

export function isTs7006Diagnostic(d: StructuredDiagnostic): boolean {
  const code = d.tsCode?.toUpperCase()
  return code === 'TS7006' || /implicit(?:ly)?\s+has\s+an\s+['`]any['`]\s+type/i.test(d.message)
}

export function findAllTs7006Diagnostics(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic[] {
  return diags.filter((d) => d.severity === 'error' && isTs7006Diagnostic(d))
}

export function parseTs7006Parameter(message: string): string | undefined {
  return message.match(PARAM_IMPLICIT)?.[1]
}

export function parseTs7006DiagnosticsFromObjective(
  objective?: string,
  file?: string
): Ts7006DiagRef[] {
  if (!objective) return []
  const refs: Ts7006DiagRef[] = []
  const seen = new Set<string>()
  for (const m of objective.matchAll(TS7006_OBJECTIVE_LINE)) {
    const diagFile = m[1]
    if (file && diagFile !== file && !diagFile.endsWith(file)) continue
    const line = Number(m[2])
    const message = m[3].trim()
    const parameterName = parseTs7006Parameter(message)
    const key = `${diagFile}:${line}:${parameterName ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({ file: diagFile, line, message, parameterName })
  }
  return refs
}

export function collectTs7006DiagnosticsForFile(
  file: string,
  sources: {
    structured?: StructuredDiagnostic[]
    objective?: string
  }
): Ts7006DiagRef[] {
  const merged = new Map<string, Ts7006DiagRef>()

  for (const d of findAllTs7006Diagnostics(sources.structured ?? [])) {
    if (d.file && d.file !== file) continue
    const line = d.line ?? 0
    const parameterName = parseTs7006Parameter(d.message)
    const key = `${line}:${parameterName ?? ''}`
    merged.set(key, {
      file,
      line: d.line,
      message: d.message,
      parameterName,
    })
  }

  for (const d of parseTs7006DiagnosticsFromObjective(sources.objective, file)) {
    const line = d.line ?? 0
    const key = `${line}:${d.parameterName ?? ''}`
    merged.set(key, { ...d, file })
  }

  return [...merged.values()].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
}

function hasReactNamespace(fileContent: string): boolean {
  return (
    /import\s+React\s+from\s+['"]react['"]/.test(fileContent) ||
    /import\s+\*\s+as\s+React\s+from\s+['"]react['"]/.test(fileContent) ||
    /\bReact\.[A-Z]/.test(fileContent)
  )
}

/** Infer explicit type for an untyped callback parameter at the error line. */
export function inferTs7006ParameterType(
  paramName: string,
  fileContent: string,
  lineIdx: number
): string {
  if (paramName === 'value' || paramName === 'operator' || paramName === 'op') {
    return 'string'
  }

  if (paramName === 'event') {
    const lines = fileContent.split('\n')
    const line = lines[lineIdx] ?? ''
    if (/onKeyDown\s*=|onKeyDown\s*:|onKeyDown=\{/.test(line)) {
      return hasReactNamespace(fileContent)
        ? 'React.KeyboardEvent<HTMLElement>'
        : 'React.KeyboardEvent'
    }
    const forward = lines.slice(lineIdx, lineIdx + 12).join('\n')
    if (
      /addEventListener\s*\(\s*['"`]keydown['"`]/.test(line) ||
      /addEventListener\s*\(\s*['"`]keydown['"`]/.test(forward)
    ) {
      return 'KeyboardEvent'
    }
    return 'KeyboardEvent'
  }

  return 'string'
}

/**
 * Add an explicit type to a single untyped parameter on the cited line (find+replace).
 */
export function tryBuildTs7006SurgicalPatch(opts: {
  fileContent: string
  line?: number
  parameterName?: string
  message?: string
}): { find: string; replace: string; summary: string } | null {
  const paramName =
    opts.parameterName ??
    (opts.message ? parseTs7006Parameter(opts.message) : undefined)
  const lineNum = opts.line ?? 0
  if (!paramName || lineNum < 1) return null

  const lines = opts.fileContent.split('\n')
  const idx = lineNum - 1
  if (idx < 0 || idx >= lines.length) return null

  const original = lines[idx]
  if (new RegExp(`\\b${paramName}\\s*:`).test(original)) return null

  const paramType = inferTs7006ParameterType(paramName, opts.fileContent, idx)
  const typedParen = `(${paramName}: ${paramType})`
  const replacements: Array<[RegExp, string]> = [
    [new RegExp(`\\(\\s*${paramName}\\s*\\)`), typedParen],
    [
      new RegExp(`\\(\\s*${paramName}\\s*,`),
      `(${paramName}: ${paramType},`,
    ],
    [
      new RegExp(`,\\s*${paramName}\\s*\\)`),
      `, ${paramName}: ${paramType})`,
    ],
    [
      new RegExp(`,\\s*${paramName}\\s*,`),
      `, ${paramName}: ${paramType},`,
    ],
  ]

  for (const [re, repl] of replacements) {
    if (!re.test(original)) continue
    const next = original.replace(re, repl)
    if (next !== original) {
      return {
        find: original,
        replace: next,
        summary: `Fix TS7006: add type to parameter ${paramName}`,
      }
    }
  }

  return null
}

/** Apply every TS7006 parameter annotation in one pass (bottom-up for stable lines). */
export function applyAllTs7006SurgicalPatches(
  fileContent: string,
  diagnostics: Ts7006DiagRef[]
): { content: string; edits: Ts7006LineEdit[]; skipped: Ts7006DiagRef[] } | null {
  const sorted = [...diagnostics]
    .filter((d) => d.line != null && d.line > 0)
    .sort((a, b) => (b.line ?? 0) - (a.line ?? 0))

  if (!sorted.length) return null

  let content = fileContent
  const edits: Ts7006LineEdit[] = []
  const skipped: Ts7006DiagRef[] = []

  for (const d of sorted) {
    const patch = tryBuildTs7006SurgicalPatch({
      fileContent: content,
      line: d.line,
      parameterName: d.parameterName,
      message: d.message,
    })
    if (!patch) {
      skipped.push(d)
      continue
    }
    if (!content.includes(patch.find)) {
      skipped.push(d)
      continue
    }
    content = content.replace(patch.find, patch.replace)
    edits.push({
      line: d.line!,
      parameterName: d.parameterName ?? parseTs7006Parameter(d.message) ?? '',
      find: patch.find,
      replace: patch.replace,
    })
  }

  if (!edits.length) return null
  return { content, edits, skipped }
}
