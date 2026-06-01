/**
 * Legacy regex/stack JSX heuristics — used only when official TS parse fails,
 * or for debug comparison logging. Must NOT override a successful TS parse.
 */
import type { PatchIssueCode } from '@/lib/agent/patch-validate'

export interface HeuristicValidationDetail {
  code: PatchIssueCode
  message: string
  line?: number
  hint?: string
}

export interface HeuristicJsxResult {
  issues: HeuristicValidationDetail[]
  stack: ReturnType<typeof analyzeJsxTagStack>
  openTagCount: number
  closeTagCount: number
}

/** Rough line where JSX tag balance diverges most. */
export function findJsxImbalanceLine(content: string): number | undefined {
  const lines = content.split('\n')
  let balance = 0
  let peak = 0
  let peakLine = 1

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const opens = (line.match(/<[A-Za-z][\w.-]*(?:\s|>|\/)/g) ?? []).length
    const closes = (line.match(/<\/[A-Za-z][\w.-]*>/g) ?? []).length
    const selfClosing = (line.match(/<[A-Za-z][\w.-]*[^>]*\/>/g) ?? []).length
    balance += opens - selfClosing - closes
    if (Math.abs(balance) > Math.abs(peak)) {
      peak = balance
      peakLine = i + 1
    }
  }
  return Math.abs(peak) > 2 ? peakLine : undefined
}

/** Collect unclosed tag names from a lightweight stack scan. */
export function analyzeJsxTagStack(content: string): {
  unbalanced: boolean
  openTags: string[]
  line?: number
} {
  const stack: Array<{ tag: string; line: number }> = []
  const tagRe = /<\/?([A-Za-z][\w.-]*)([^>]*?)(\/)?>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(content)) !== null) {
    const full = m[0]
    const name = m[1]
    const attrs = m[2] ?? ''
    const selfClose = m[3] === '/' || attrs.trimEnd().endsWith('/')
    const line = content.slice(0, m.index).split('\n').length

    if (full.startsWith('</')) {
      const top = stack.pop()
      if (!top || top.tag.toLowerCase() !== name.toLowerCase()) {
        return {
          unbalanced: true,
          openTags: stack.map((s) => s.tag),
          line,
        }
      }
      continue
    }
    if (!selfClose) {
      stack.push({ tag: name, line })
    }
  }

  if (stack.length > 0) {
    return {
      unbalanced: true,
      openTags: stack.map((s) => s.tag),
      line: stack[stack.length - 1]?.line,
    }
  }
  return { unbalanced: false, openTags: [] }
}

/** Run custom stack/tag-count heuristics (may false-positive on valid TSX). */
export function runHeuristicJsxValidation(
  path: string,
  content: string
): HeuristicJsxResult {
  const issues: HeuristicValidationDetail[] = []
  if (!/\.(tsx|jsx)$/i.test(path)) {
    return {
      issues,
      stack: { unbalanced: false, openTags: [] },
      openTagCount: 0,
      closeTagCount: 0,
    }
  }

  const openTags = (content.match(/<[A-Za-z][\w.-]*[\s>]/g) ?? []).length
  const closeTags = (content.match(/<\/[A-Za-z][\w.-]*>/g) ?? []).length
  const jsxStack = analyzeJsxTagStack(content)
  const imbalanceLine = findJsxImbalanceLine(content)

  if ((openTags > 0 && Math.abs(openTags - closeTags) > 2) || jsxStack.unbalanced) {
    const tagHint = jsxStack.openTags.length
      ? `Heuristic open stack: ${jsxStack.openTags.slice(-5).join(', ')}`
      : `Heuristic tag counts open=${openTags} close=${closeTags}`
    issues.push({
      code: 'jsx_unbalanced',
      message: 'Heuristic: possible unbalanced JSX tags',
      line: jsxStack.line ?? imbalanceLine,
      hint: tagHint,
    })
  }

  return { issues, stack: jsxStack, openTagCount: openTags, closeTagCount: closeTags }
}

export function buildValidatorComparisonLog(opts: {
  officialOk: boolean
  officialSummary: string
  officialDiagnostics: Array<{ line: number; column: number; message: string; code?: number }>
  heuristic: HeuristicJsxResult
}): string {
  const lines: string[] = [
    `Official TS parser: ${opts.officialOk ? 'succeeded' : 'failed'}`,
    opts.officialSummary,
  ]

  if (!opts.officialOk && opts.officialDiagnostics.length) {
    lines.push('', 'Parser diagnostics:')
    for (const d of opts.officialDiagnostics.slice(0, 5)) {
      const code = d.code != null ? ` TS${d.code}` : ''
      lines.push(`  - ${d.line}:${d.column}${code}: ${d.message}`)
    }
  }

  lines.push(
    '',
    `Custom stack heuristic: ${opts.heuristic.issues.length ? 'would reject' : 'no issues'}`,
    `  tag counts: open=${opts.heuristic.openTagCount} close=${opts.heuristic.closeTagCount}`,
    `  stack unbalanced: ${opts.heuristic.stack.unbalanced}`,
    opts.heuristic.stack.openTags.length
      ? `  open stack: ${opts.heuristic.stack.openTags.join(', ')}`
      : ''
  )

  if (opts.officialOk && opts.heuristic.issues.length) {
    lines.push(
      '',
      'Note: heuristics would have false-positive rejected this file; official parser wins.'
    )
  }

  return lines.filter(Boolean).join('\n')
}
