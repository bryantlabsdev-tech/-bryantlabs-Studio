import type { StructuredDiagnostic } from '@/types/agent-run'

/** True when diagnostic is TS2872 always-truthy expression. */
export function isTs2872Diagnostic(d: StructuredDiagnostic): boolean {
  const code = d.tsCode?.toUpperCase()
  return code === 'TS2872' || /always truthy/i.test(d.message)
}

/**
 * Surgical line fix for common always-truthy `||` patterns.
 * Returns updated line text when a safe rewrite is known.
 */
export function repairTs2872Line(line: string): { line: string; repaired: boolean } {
  const orString = line.match(/^(\s*)(.+?)\s*\|\|\s*(['"`][^'"`]*['"`])\s*(.*)$/)
  if (orString) {
    const [, indent, lhs, rhs, rest] = orString
    const lhsTrim = lhs.trim()
    if (/^['"`]/.test(lhsTrim)) return { line, repaired: false }
    return {
      line: `${indent}${lhsTrim} ?? ${rhs}${rest}`,
      repaired: true,
    }
  }

  const orNumber = line.match(/^(\s*)(.+?)\s*\|\|\s*(\d+)\s*(.*)$/)
  if (orNumber) {
    const [, indent, lhs, rhs, rest] = orNumber
    const lhsTrim = lhs.trim()
    if (/^['"`]/.test(lhsTrim)) return { line, repaired: false }
    return {
      line: `${indent}${lhsTrim} !== 0 ? ${lhsTrim} : ${rhs}${rest}`,
      repaired: true,
    }
  }

  const andTruthy = line.match(/^(\s*)if\s*\(\s*(.+?)\s*&&\s*(.+?)\s*\)\s*(.*)$/)
  if (andTruthy) {
    const [, indent, left, right, rest] = andTruthy
    if (/^['"`]/.test(left.trim())) return { line, repaired: false }
    return {
      line: `${indent}if (${right.trim()}) ${rest}`.trimEnd(),
      repaired: true,
    }
  }

  return { line, repaired: false }
}

export function tryBuildTs2872SurgicalPatch(opts: {
  fileContent: string
  line?: number
}): { find: string; replace: string; summary: string } | null {
  const lineNum = opts.line ?? 0
  if (lineNum < 1) return null
  const lines = opts.fileContent.split('\n')
  const idx = lineNum - 1
  if (idx < 0 || idx >= lines.length) return null
  const original = lines[idx]
  const fixed = repairTs2872Line(original)
  if (!fixed.repaired || fixed.line === original) return null
  return {
    find: original,
    replace: fixed.line,
    summary: 'Fix TS2872 always-truthy expression on cited line',
  }
}
