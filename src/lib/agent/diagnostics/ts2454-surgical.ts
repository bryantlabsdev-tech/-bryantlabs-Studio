import type { StructuredDiagnostic } from '@/types/agent-run'

const USED_BEFORE = /Variable\s+'(\w+)'\s+is used before being assigned/i

export function isTs2454Diagnostic(d: StructuredDiagnostic): boolean {
  const code = d.tsCode?.toUpperCase()
  return code === 'TS2454' || USED_BEFORE.test(d.message)
}

export function parseTs2454Variable(message: string): string | undefined {
  return message.match(USED_BEFORE)?.[1]
}

function findEnclosingFunctionStart(lines: string[], fromIndex: number): number {
  for (let i = fromIndex; i >= 0; i--) {
    if (
      /=>\s*\{/.test(lines[i]) ||
      /function\s+\w*\s*\(/.test(lines[i]) ||
      /useCallback\s*\(\s*\(/.test(lines[i]) ||
      /useCallback\s*\(\s*function/.test(lines[i])
    ) {
      return i
    }
  }
  return Math.max(0, fromIndex - 30)
}

function extractFunctionParams(lines: string[], start: number, end: number): string[] {
  const slice = lines.slice(start, end + 1).join('\n')
  const params: string[] = []
  const re = /\(\s*([^)]*)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(slice))) {
    const inner = m[1]
    for (const part of inner.split(',')) {
      const name = part.trim().match(/^(\w+)\s*(?::|$)/)?.[1]
      if (name && !params.includes(name)) params.push(name)
    }
  }
  return params
}

function inferInitializer(
  varName: string,
  block: string,
  params: string[]
): string | null {
  if (varName === 'result' && params.includes('next')) return 'next'
  if (params.includes('display') && /setDisplay\s*\(\s*result\b|String\s*\(\s*result\b/.test(block)) {
    return 'display'
  }
  if (
    /Number\s*\(\s*result\b|result\s*[+\-*/]|stored\s*[+\-*/]\s*result|!\s*Number\.isFinite\s*\(\s*result\b/.test(
      block
    )
  ) {
    return params.includes('next') ? 'next' : '0'
  }
  if (/setDisplay\s*\(\s*result\b|`[^`]*\$\{result\}/.test(block)) {
    return params.includes('display') ? 'display' : "''"
  }
  if (params.length === 1) return params[0]
  return null
}

/**
 * Fix `let name;` used before assignment in a function block (common calculator applyPending bug).
 */
export function tryBuildTs2454SurgicalPatch(opts: {
  fileContent: string
  line?: number
  variableName?: string
}): { find: string; replace: string; summary: string } | null {
  const varName = opts.variableName ?? 'result'
  const lineNum = opts.line ?? 0
  if (lineNum < 1) return null

  const lines = opts.fileContent.split('\n')
  const errIdx = lineNum - 1
  if (errIdx < 0 || errIdx >= lines.length) return null

  const fnStart = findEnclosingFunctionStart(lines, errIdx)
  let fnEnd = errIdx
  let depth = 0
  for (let i = fnStart; i < lines.length; i++) {
    const open = (lines[i].match(/\{/g) ?? []).length
    const close = (lines[i].match(/\}/g) ?? []).length
    depth += open - close
    fnEnd = i
    if (i > fnStart && depth <= 0) break
  }

  const uninitRe = new RegExp(`^(\\s*)let\\s+${varName}\\s*;\\s*$`)
  const params = extractFunctionParams(lines, fnStart, fnEnd)
  const block = lines.slice(fnStart, fnEnd + 1).join('\n')
  const init = inferInitializer(varName, block, params)

  for (let i = fnStart; i <= fnEnd; i++) {
    const m = lines[i].match(uninitRe)
    if (!m || !init) continue
    const indent = m[1]
    const original = lines[i]
    const replacement = `${indent}let ${varName} = ${init}`
    if (replacement === original) continue
    return {
      find: original,
      replace: replacement,
      summary: `Fix TS2454: initialize ${varName} before use`,
    }
  }

  const declRe = new RegExp(`^(\\s*)let\\s+${varName}\\s*;`)
  for (let i = fnStart; i <= fnEnd; i++) {
    const m = lines[i].match(declRe)
    if (!m || !init) continue
    const original = lines[i]
    const replacement = original.replace(declRe, `$1let ${varName} = ${init}`)
    if (replacement === original) continue
    return {
      find: original,
      replace: replacement,
      summary: `Fix TS2454: initialize ${varName} before use`,
    }
  }

  return null
}
