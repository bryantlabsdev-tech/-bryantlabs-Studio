import type { StructuredDiagnostic } from '@/types/agent-run'

const TYPE_ASSIGN_RE =
  /Type\s+'([^']+)'\s+is not assignable to type\s+'([^']+)'/i
const ARG_ASSIGN_RE =
  /Argument of type\s+'([^']+)'\s+is not assignable to parameter of type\s+'([^']+)'/i
const TS2322_OBJECTIVE_LINE =
  /-?\s*(\S+):(\d+)(?::(\d+))?\s+\[(TS2322|TS2345)\]\s+(.+?)(?:\n|$)/g

export interface Ts2322DiagRef {
  line?: number
  column?: number
  message: string
  file?: string
  tsCode?: string
  sourceType?: string
  targetType?: string
  lineText?: string
}

export interface Ts2322LineEdit {
  line: number
  summary: string
  find: string
  replace: string
}

export function parseTs2322Types(message: string): {
  sourceType?: string
  targetType?: string
} {
  const m = message.match(TYPE_ASSIGN_RE) ?? message.match(ARG_ASSIGN_RE)
  if (!m) return {}
  return { sourceType: m[1], targetType: m[2] }
}

export function isTs2322Diagnostic(d: StructuredDiagnostic): boolean {
  const code = d.tsCode?.toUpperCase()
  if (code === 'TS2322') return true
  if (code === 'TS2345' && /not assignable/i.test(d.message)) return true
  return TYPE_ASSIGN_RE.test(d.message) || ARG_ASSIGN_RE.test(d.message)
}

export function findAllTs2322Diagnostics(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic[] {
  return diags.filter((d) => d.severity === 'error' && isTs2322Diagnostic(d))
}

export function findPrimaryTs2322Diagnostic(
  diags: StructuredDiagnostic[]
): StructuredDiagnostic | undefined {
  return findAllTs2322Diagnostics(diags)[0]
}

export function parseTs2322DiagnosticsFromObjective(
  objective?: string,
  file?: string
): Ts2322DiagRef[] {
  if (!objective) return []
  const refs: Ts2322DiagRef[] = []
  const seen = new Set<string>()
  for (const m of objective.matchAll(TS2322_OBJECTIVE_LINE)) {
    const diagFile = m[1]
    if (file && diagFile !== file && !diagFile.endsWith(file)) continue
    const line = Number(m[2])
    const column = m[3] ? Number(m[3]) : undefined
    const tsCode = m[4].toUpperCase()
    const message = m[5].trim()
    const { sourceType, targetType } = parseTs2322Types(message)
    const key = `${diagFile}:${line}:${sourceType ?? ''}:${targetType ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({
      file: diagFile,
      line,
      column,
      message,
      tsCode,
      sourceType,
      targetType,
    })
  }
  return refs
}

export function collectTs2322DiagnosticsForFile(
  file: string,
  sources: {
    structured?: StructuredDiagnostic[]
    objective?: string
    fileContent?: string
  }
): Ts2322DiagRef[] {
  const merged = new Map<string, Ts2322DiagRef>()
  const lines = sources.fileContent?.split('\n') ?? []

  for (const d of findAllTs2322Diagnostics(sources.structured ?? [])) {
    if (d.file && d.file !== file) continue
    const { sourceType, targetType } = parseTs2322Types(d.message)
    const line = d.line ?? 0
    const key = `${line}:${sourceType ?? ''}:${targetType ?? ''}`
    const lineText = line > 0 ? lines[line - 1] : undefined
    merged.set(key, {
      file,
      line: d.line,
      column: d.column,
      message: d.message,
      tsCode: d.tsCode?.toUpperCase(),
      sourceType,
      targetType,
      lineText,
    })
  }

  for (const d of parseTs2322DiagnosticsFromObjective(sources.objective, file)) {
    const line = d.line ?? 0
    const key = `${line}:${d.sourceType ?? ''}:${d.targetType ?? ''}`
    const lineText = line > 0 ? lines[line - 1] : undefined
    merged.set(key, { ...d, file, lineText })
  }

  return [...merged.values()].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
}

const DISPLAY_STATE_RE =
  /display|expression|currentInput|currentValue|readout|operand/i

export function isCalculatorDisplayStateName(name: string): boolean {
  return DISPLAY_STATE_RE.test(name)
}

function normalizeType(t?: string): string {
  return (t ?? '').toLowerCase().replace(/\s+/g, '')
}

function isStringType(t?: string): boolean {
  const n = normalizeType(t)
  return n === 'string' || n.includes('string')
}

function isNumberType(t?: string): boolean {
  const n = normalizeType(t)
  return n === 'number' || n.includes('number')
}

/** True when the line is JSX markup, not TypeScript logic. */
export function isJsxSourceLine(line: string): boolean {
  const t = line.trim()
  if (!t) return false
  if (/style\s*=\s*\{\{/.test(t)) return true
  if (/^<\/?[A-Za-z]/.test(t)) return true
  if (/^\s*\/>\s*$/.test(t)) return true
  if (/className\s*=/.test(t) && /<[A-Za-z]/.test(t)) return true
  return false
}

function wrapSetStateCall(
  line: string,
  setterRe: RegExp,
  expr: string,
  indent: string,
  setterName: string
): string {
  const trimmedExpr = expr.trim()
  if (/^String\s*\(/.test(trimmedExpr) || /^`/.test(trimmedExpr)) {
    return line
  }
  if (/^['"]/.test(trimmedExpr)) {
    return line
  }
  return `${indent}set${setterName}(String(${trimmedExpr}))`
}

function tryFixNumberToStringOnLine(
  line: string,
  sourceType?: string,
  targetType?: string
): string | null {
  if (!isNumberType(sourceType) || !isStringType(targetType)) return null

  const setDisplay = line.match(/^(\s*)setDisplay\s*\(\s*([^)]+)\s*\)\s*;?\s*$/)
  if (setDisplay) {
    const next = wrapSetStateCall(line, /setDisplay/, setDisplay[2], setDisplay[1], 'Display')
    return next !== line ? next : null
  }

  const setNamed = line.match(/^(\s*)set([A-Za-z]\w*)\s*\(\s*([^)]+)\s*\)\s*;?\s*$/)
  if (setNamed && isCalculatorDisplayStateName(setNamed[2])) {
    const next = wrapSetStateCall(line, /set/, setNamed[3], setNamed[1], setNamed[2])
    return next !== line ? next : null
  }

  const assign = line.match(/^(\s*)(\w+)\s*=\s*([^;]+)\s*;?\s*$/)
  if (assign && isCalculatorDisplayStateName(assign[2])) {
    const rhs = assign[3].trim()
    if (!/^String\s*\(/.test(rhs) && !/^['"`]/.test(rhs)) {
      return `${assign[1]}${assign[2]} = String(${rhs})`
    }
  }

  return null
}

function tryFixStringToNumberOnLine(
  line: string,
  sourceType?: string,
  targetType?: string
): string | null {
  if (!isStringType(sourceType) || !isNumberType(targetType)) return null

  if (/useState\s*<\s*number\s*>/.test(line)) {
    let next = line.replace(/useState\s*<\s*number\s*>/g, 'useState<string>')
    next = next.replace(/useState\s*\(\s*0\s*\)/g, "useState('0')")
    next = next.replace(/useState\s*<\s*string\s*>\s*\(\s*0\s*\)/g, "useState('0')")
    return next !== line ? next : null
  }

  if (/useState\s*\(\s*0\s*\)/.test(line) && /display|expression|input/i.test(line)) {
    const next = line.replace(/useState\s*\(\s*0\s*\)/, "useState('0')")
    return next !== line ? next : null
  }

  const typedNumberState = line.match(
    /^(\s*)const\s+\[(\w+)\s*,\s*(set\w+)\]\s*=\s*useState\s*<\s*number\s*>\s*\(([^)]*)\)/
  )
  if (typedNumberState && isCalculatorDisplayStateName(typedNumberState[2])) {
    const init = typedNumberState[4].trim() === '0' ? "'0'" : `'${typedNumberState[4].trim()}'`
    return `${typedNumberState[1]}const [${typedNumberState[2]}, ${typedNumberState[3]}] = useState(${init})`
  }

  return null
}

function findDisplayUseStateLineIndex(lines: string[], nearLine: number): number | null {
  const start = Math.max(0, nearLine - 80)
  for (let i = nearLine - 1; i >= start; i--) {
    const l = lines[i]
    if (!/useState/.test(l)) continue
    if (/display|expression|currentInput/i.test(l)) return i
    if (/const\s+\[\s*\w+\s*,/.test(l) && i < nearLine) return i
  }
  return null
}

function tryFixRelatedUseState(
  lines: string[],
  errIdx: number,
  sourceType?: string,
  targetType?: string
): Ts2322LineEdit | null {
  const stateIdx = findDisplayUseStateLineIndex(lines, errIdx)
  if (stateIdx == null) return null
  const original = lines[stateIdx]
  const fixed =
    tryFixStringToNumberOnLine(original, sourceType, targetType) ??
    tryFixNumberToStringOnLine(original, sourceType, targetType)
  if (!fixed || fixed === original) return null
  return {
    line: stateIdx + 1,
    find: original,
    replace: fixed,
    summary: `Fix TS2322: calculator display state should be string (line ${stateIdx + 1})`,
  }
}

export function tryBuildTs2322LineEdit(
  fileContent: string,
  ref: Ts2322DiagRef
): Ts2322LineEdit | null {
  const lineNum = ref.line ?? 0
  if (lineNum < 1) return null

  const lines = fileContent.split('\n')
  const errIdx = lineNum - 1
  if (errIdx < 0 || errIdx >= lines.length) return null

  const original = lines[errIdx]
  if (isJsxSourceLine(original)) return null

  const sourceType = ref.sourceType ?? parseTs2322Types(ref.message).sourceType
  const targetType = ref.targetType ?? parseTs2322Types(ref.message).targetType

  const fixed =
    tryFixNumberToStringOnLine(original, sourceType, targetType) ??
    tryFixStringToNumberOnLine(original, sourceType, targetType)

  if (fixed && fixed !== original) {
    return {
      line: lineNum,
      find: original,
      replace: fixed,
      summary: `Fix TS2322 at line ${lineNum}: ${sourceType ?? '?'} → ${targetType ?? '?'}`,
    }
  }

  return tryFixRelatedUseState(lines, errIdx, sourceType, targetType)
}

export function applyAllTs2322SurgicalPatches(
  fileContent: string,
  refs: Ts2322DiagRef[]
): { content: string; edits: Ts2322LineEdit[]; skipped: Ts2322DiagRef[] } | null {
  if (!refs.length) return null

  let content = fileContent
  const edits: Ts2322LineEdit[] = []
  const skipped: Ts2322DiagRef[] = []

  for (const ref of refs) {
    const edit = tryBuildTs2322LineEdit(content, {
      ...ref,
      lineText: ref.line ? content.split('\n')[ref.line - 1] : ref.lineText,
    })
    if (!edit) {
      skipped.push(ref)
      continue
    }
    if (!content.includes(edit.find)) {
      skipped.push(ref)
      continue
    }
    const next = content.replace(edit.find, edit.replace)
    if (next === content) {
      skipped.push(ref)
      continue
    }
    content = next
    edits.push(edit)
  }

  if (!edits.length) return null
  return { content, edits, skipped }
}

export function suggestTs2322Patch(ref: Ts2322DiagRef): string {
  const { sourceType, targetType } = {
    sourceType: ref.sourceType ?? parseTs2322Types(ref.message).sourceType,
    targetType: ref.targetType ?? parseTs2322Types(ref.message).targetType,
  }
  const line = ref.lineText?.trim() ?? ''
  if (isNumberType(sourceType) && isStringType(targetType)) {
    if (/setDisplay\s*\(/.test(line)) {
      return 'Wrap the setter argument with String(...), e.g. setDisplay(String(result))'
    }
    return 'Convert numeric result with String(...) before assigning to display state'
  }
  if (isStringType(sourceType) && isNumberType(targetType)) {
    return "Use useState<string>('0') for calculator display — not useState<number>(0)"
  }
  return 'Align display/expression state types with string values (calculator UI)'
}
