import type { PatchValidationDetail } from '@/lib/agent/patch-validate'
import { computeLineDiff } from '@/lib/agent/diff'
import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import {
  buildBroadUiFullContentPathReminder,
  requiresBroadUiFullContentForm,
} from '@/lib/agent/broad-ui-edit-prompt'
import { buildTargetedTsRepairRetryPrompt } from '@/lib/agent/targeted-surgical-edit'
export type EditRetryMode =
  | 'surgical_replace'
  | 'reduced_scope'
  | 'line_range'
  | 'minimal_incremental'
  | 'full_regeneration'
  | 'deterministic_template'

/** Monotonic escalation — higher rank never downgrades mid-run. */
export const STRATEGY_RANK: Record<EditRetryMode, number> = {
  surgical_replace: 0,
  reduced_scope: 1,
  line_range: 2,
  minimal_incremental: 3,
  full_regeneration: 4,
  deterministic_template: 5,
}

export function isFullRegenerationStrategy(
  mode: EditRetryMode | undefined
): boolean {
  if (!mode) return false
  return mode === 'full_regeneration' || mode === 'deterministic_template'
}

export function compareStrategyRank(a: EditRetryMode, b: EditRetryMode): number {
  return STRATEGY_RANK[a] - STRATEGY_RANK[b]
}

export const SURGICAL_STRATEGY_ORDER: EditRetryMode[] = [
  'surgical_replace',
  'reduced_scope',
  'line_range',
  'minimal_incremental',
]

export function isReactFile(path: string): boolean {
  return /\.(tsx|jsx)$/i.test(path)
}

/** Detect inline JSX style object literals: style={{ ... }} */
export function hasInlineStyleObject(content: string): boolean {
  return /style\s*=\s*\{\{[\s\S]*?\}\}/m.test(content)
}

/** Retry #1 → smaller scope; #2 → line-range; #3 → minimal incremental only */
export function getEditRetryMode(retryCount: number): EditRetryMode {
  if (retryCount <= 0) return 'surgical_replace'
  if (retryCount === 1) return 'reduced_scope'
  if (retryCount === 2) return 'line_range'
  return 'minimal_incremental'
}

export function getRetryStrategyLabel(mode: EditRetryMode): string {
  switch (mode) {
    case 'surgical_replace':
      return 'Using surgical find/replace…'
    case 'reduced_scope':
      return 'Retrying with smaller JSX patch…'
    case 'line_range':
      return 'Switching to line-range edit…'
    case 'minimal_incremental':
      return 'Falling back to surgical replace only…'
    case 'full_regeneration':
      return 'Running full component regeneration…'
    case 'deterministic_template':
      return 'Applying built-in template…'
    default:
      return 'Retrying edit…'
  }
}

export interface ReactComponentAnalysis {
  isReactFile: boolean
  componentName?: string
  returnBlockStart?: number
  returnBlockEnd?: number
  hookLines: number[]
  importLines: number[]
  summary: string
}

/** Format React structure for read_file / recovery prompts. */
export function formatReactEditContext(
  path: string,
  content: string,
  opts?: { fileEditPolicy?: FileEditPolicyResolution }
): string {
  if (requiresBroadUiFullContentForm(opts?.fileEditPolicy)) {
    const reminder = buildBroadUiFullContentPathReminder(path)
    if (reminder) {
      return `REACT EDIT CONTEXT — BROAD UI REBUILD (Form B required):\n${reminder}`
    }
  }
  const a = analyzeReactFile(path, content)
  if (!a.isReactFile) return ''
  const lines: string[] = ['REACT EDIT CONTEXT (use for surgical find/replace):']
  if (a.componentName) lines.push(`- Component: ${a.componentName}`)
  if (a.importLines.length) {
    lines.push(`- Imports: lines ${a.importLines[0]}-${a.importLines[a.importLines.length - 1]}`)
  }
  if (a.hookLines.length) {
    lines.push(`- Hooks: lines ${a.hookLines.slice(0, 8).join(', ')}`)
  }
  if (a.returnBlockStart) {
    lines.push(
      `- return() JSX: lines ${a.returnBlockStart}-${a.returnBlockEnd} (edit inside here only)`
    )
  }
  if (hasInlineStyleObject(content)) {
    lines.push('- Inline style object detected (style={{...}}): prefer className + index.css edits')
  }
  lines.push('- Use form A only: find+replace on 1–6 lines; never fullContent')
  return lines.join('\n')
}

export function analyzeReactFile(path: string, content: string): ReactComponentAnalysis {
  if (!isReactFile(path)) {
    return { isReactFile: false, hookLines: [], importLines: [], summary: '' }
  }

  const lines = content.split('\n')
  const hookLines: number[] = []
  const importLines: number[] = []

  let componentName: string | undefined
  const compMatch = content.match(
    /export\s+default\s+function\s+(\w+)|function\s+(\w+)\s*\([^)]*\)\s*\{[\s\S]*?return\s*\(/
  )
  if (compMatch) componentName = compMatch[1] ?? compMatch[2]

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*import\s+/.test(line)) importLines.push(i + 1)
    if (/\buse[A-Z]\w*\s*\(/.test(line)) hookLines.push(i + 1)
  }

  let returnBlockStart: number | undefined
  let returnBlockEnd: number | undefined
  const returnIdx = lines.findIndex((l) => /\breturn\s*\(/.test(l))
  if (returnIdx >= 0) {
    returnBlockStart = returnIdx + 1
    let depth = 0
    for (let i = returnIdx; i < lines.length; i++) {
      const line = lines[i]
      for (const ch of line) {
        if (ch === '(') depth++
        if (ch === ')') depth--
      }
      if (i > returnIdx && depth <= 0) {
        returnBlockEnd = i + 1
        break
      }
    }
    if (!returnBlockEnd) returnBlockEnd = lines.length
  }

  const parts = [
    `React file: ${path.split('/').pop()}`,
    componentName ? `Component: ${componentName}` : null,
    returnBlockStart
      ? `return() block: lines ${returnBlockStart}-${returnBlockEnd ?? '?'}`
      : 'No return() block detected',
    hookLines.length ? `Hooks near lines: ${hookLines.slice(0, 6).join(', ')}` : null,
    importLines.length ? `Imports: lines 1-${importLines[importLines.length - 1]}` : null,
  ].filter(Boolean)

  return {
    isReactFile: true,
    componentName,
    returnBlockStart,
    returnBlockEnd,
    hookLines,
    importLines,
    summary: parts.join(' · '),
  }
}

export interface PatchMinimalityScore {
  changedLines: number
  totalLines: number
  changeRatio: number
  jsxMutations: number
  score: number
  tooLarge: boolean
}

export function scorePatchMinimality(
  before: string,
  after: string,
  path: string
): PatchMinimalityScore {
  const diff = computeLineDiff(before, after)
  const changedLines = diff.filter((l) => l.type !== 'context').length
  const totalLines = Math.max(before.split('\n').length, 1)
  const changeRatio = changedLines / totalLines

  const jsxMutations =
    diff.filter((l) => l.type !== 'context' && /[<>{}\/]/.test(l.content)).length

  let score = 100
  score -= Math.min(50, Math.round(changeRatio * 120))
  score -= Math.min(25, jsxMutations)
  if (changedLines > 40) score -= 15

  const tooLarge =
    isReactFile(path) &&
    (changeRatio > 0.28 || changedLines > 55 || (jsxMutations > 25 && changeRatio > 0.12))

  return {
    changedLines,
    totalLines,
    changeRatio,
    jsxMutations,
    score: Math.max(0, score),
    tooLarge,
  }
}

/** Block whole-component / whole-return rewrites in tool args (safe mode). */
export function isOversizedToolEdit(
  before: string,
  find: string,
  replace: string
): boolean {
  if (!find.trim()) return false
  const ratio = find.length / Math.max(before.length, 1)
  if (ratio > 0.32) return true
  const findLines = find.split('\n').length
  if (findLines > 18 && /return\s*\(/.test(find)) return true
  if (replace.split('\n').length > 40 && findLines > 10) return true
  return false
}

/**
 * Apply safe-mode constraints before building a patch.
 * Mutates strategy based on retry count for React files.
 */
export function countJsxSiblingRoots(fragment: string): number {
  const lines = fragment.split('\n')
  let count = 0
  for (const line of lines) {
    const t = line.trim()
    if (/^<[A-Za-z][\w.-]*[\s>]/.test(t) && !t.startsWith('</')) count++
  }
  return count
}

/** True when find/replace only touches TypeScript logic lines (not JSX). */
export function isTypescriptOnlySurgicalEdit(
  find: string,
  replace: string,
  errorLine?: number,
  before?: string
): boolean {
  if (/style\s*=\s*\{\{/.test(find + replace)) return false
  if (errorLine != null && errorLine > 0 && before) {
    const line = before.split('\n')[errorLine - 1] ?? ''
    if (/^[\s]*<\/?[A-Za-z]/.test(line.trim()) || /style\s*=\s*\{\{/.test(line)) {
      return false
    }
  }
  const chunks = [find, replace].filter(Boolean)
  return chunks.every((c) => !/<\/?[A-Za-z][\w.-]*[\s>]/.test(c) && !/style\s*=\s*\{\{/.test(c))
}

export function applyReactSafeMode(
  path: string,
  args: Record<string, unknown>,
  before: string,
  retryCount: number,
  forcedMode?: EditRetryMode,
  opts?: {
    mustNarrowScope?: boolean
    lastFindLength?: number
    /** Broad rebuild / full regen — skip surgical-only restrictions */
    allowBroadRewrite?: boolean
    /** Run-created component policy — allow fullContent, disable surgical blocks */
    runCreatedComponentPolicy?: boolean
    /** Targeted TS repair on a non-JSX line — allow edits despite inline styles elsewhere */
    isTargetedTsRepair?: boolean
    targetedErrorLine?: number
  }
): { args: Record<string, unknown>; blocked?: string; mode: EditRetryMode } {
  const mode = forcedMode ?? getEditRetryMode(retryCount)
  const out: Record<string, unknown> = {
    ...args,
    ...(opts?.allowBroadRewrite ? { allowFullRewrite: true } : {}),
  }

  if (
    isFullRegenerationStrategy(mode) ||
    opts?.allowBroadRewrite ||
    opts?.runCreatedComponentPolicy
  ) {
    if (opts?.runCreatedComponentPolicy) {
      out.allowFullRewrite = true
    }
    return { args: out, mode }
  }
  const fullContent = typeof out.fullContent === 'string' ? out.fullContent : ''

  if (!isReactFile(path)) {
    return { args: out, mode }
  }

  const find = typeof out.find === 'string' ? out.find : ''
  const replace = typeof out.replace === 'string' ? out.replace : ''
  const tsOnlyTargeted =
    opts?.isTargetedTsRepair &&
    isTypescriptOnlySurgicalEdit(find, replace, opts.targetedErrorLine, before)

  if (hasInlineStyleObject(before) && !opts?.allowBroadRewrite && !tsOnlyTargeted) {
    return {
      args: out,
      mode,
      blocked:
        'Inline style object detected (style={{...}}). Surgical JSX find/replace is unstable here — use broad_rebuild/fullContent regeneration and move styles to className + index.css.',
    }
  }

  if (opts?.mustNarrowScope && find.length > 100) {
    return {
      args: out,
      mode,
      blocked:
        'This region failed twice — narrow scope ONLY. find must be ≤100 chars (single tag or one prop line). Do not edit parent/sibling subtrees.',
    }
  }

  if (retryCount > 0 && opts?.lastFindLength && find.length > opts.lastFindLength) {
    return {
      args: out,
      mode,
      blocked: `Retry must be SMALLER than the previous attempt (find was ${opts.lastFindLength} chars, yours is ${find.length}). Use a shorter find string.`,
    }
  }

  if (find.trim() && countJsxSiblingRoots(find) > 1 && mode !== 'surgical_replace') {
    return {
      args: out,
      mode,
      blocked:
        'find spans multiple JSX sibling elements — edit ONE element at a time (single opening tag + its closing tag).',
    }
  }

  if (fullContent.trim() && out.allowFullRewrite !== true) {
    return {
      args: out,
      mode,
      blocked:
        'fullContent is blocked for .tsx/.jsx (React safe mode). Use find+replace on the smallest JSX fragment. Set allowFullRewrite only if the user explicitly requested a full rewrite.',
    }
  }

  if (isOversizedToolEdit(before, find, replace)) {
    return {
      args: out,
      mode,
      blocked:
        'Edit scope is too large — find/replace must be a small fragment, not the whole component or entire return().',
    }
  }

  if (mode === 'reduced_scope' && find.length > 120) {
    return {
      args: out,
      mode,
      blocked:
        'Retry #1: reduce scope — find must be under ~120 characters (single JSX element or one prop line).',
    }
  }

  if (mode === 'line_range') {
    out.targetKind = 'line_range'
    if (typeof out.lineStart !== 'number' && typeof out.lineEnd !== 'number') {
      return {
        args: out,
        mode,
        blocked:
          'Retry #2: use lineStart + lineEnd + replace for a narrow line range (3–8 lines max). Do NOT replace the whole return().',
      }
    }
    const span =
      typeof out.lineStart === 'number' && typeof out.lineEnd === 'number'
        ? out.lineEnd - out.lineStart
        : 999
    if (span > 12) {
      return {
        args: out,
        mode,
        blocked: 'Line range too wide — use at most 12 lines in lineStart/lineEnd.',
      }
    }
  }

  if (mode === 'minimal_incremental') {
    delete out.fullContent
    out.targetKind = 'jsx'
    if (!find.trim() || find.split('\n').length > 6) {
      return {
        args: out,
        mode,
        blocked:
          'Retry #3: minimal incremental edit only — find must be 1–6 lines copied exactly from the file.',
      }
    }
  }

  if (!out.targetKind && /\.(tsx|jsx)$/i.test(path)) {
    out.targetKind = 'jsx'
  }

  return { args: out, mode }
}

export function buildJsxRecoveryInstructions(opts: {
  path: string
  before: string
  retryCount: number
  maxRetries: number
  details: PatchValidationDetail[]
  escalated: boolean
  suggestFullRewrite?: boolean
  fileEditPolicy?: FileEditPolicyResolution
}): string {
  const { path, before, retryCount, maxRetries, details, escalated, suggestFullRewrite, fileEditPolicy } =
    opts
  const lines: string[] = []

  if (
    fileEditPolicy?.selectedPolicy === 'surgicalRequired' &&
    /TypeScript diagnostic targeted fix|Targeted build\/error repair/i.test(
      fileEditPolicy.reason ?? ''
    )
  ) {
    return buildTargetedTsRepairRetryPrompt()
  }

  if (requiresBroadUiFullContentForm(fileEditPolicy)) {
    const reminder = buildBroadUiFullContentPathReminder(path)
    if (reminder) {
      lines.push('BROAD UI REBUILD — use Form B (fullContent) for the entire file.')
      lines.push(reminder)
      lines.push('')
      lines.push('All validation issues:')
      for (const d of details) {
        const loc = d.line != null ? ` (line ${d.line})` : ''
        lines.push(`- ${d.message}${loc}`)
      }
      return lines.join('\n')
    }
  }

  const mode = getEditRetryMode(retryCount)
  const analysis = analyzeReactFile(path, before)

  if (suggestFullRewrite) {
    lines.push(getRetryStrategyLabel('full_regeneration'))
    lines.push(
      'FULL COMPONENT REGENERATION (mandatory next step):',
      '- Use edit_file with fullContent for the entire file (allowFullRewrite: true)',
      '- Do NOT use find/replace — replace the whole component with valid TSX',
      '- For entry-point rebuilds: update App.tsx and companion CSS together when needed'
    )
    lines.push('')
  } else {
    lines.push(getRetryStrategyLabel(mode))
  }
  lines.push('')
  lines.push('JSX SAFE MODE (mandatory for .tsx/.jsx):')
  lines.push('- Preserve JSX hierarchy, indentation, matching open/close tags, and <> fragments')
  lines.push('- Do NOT rewrite entire return() or the full component')
  lines.push('- Do NOT use fullContent unless creating a new file')
  lines.push('- Copy find text verbatim from read_file — smallest fragment that includes the bug')
  lines.push('- Prefer className + index.css over inline style={{...}} object literals')

  if (analysis.isReactFile) {
    lines.push('', 'Component context:', analysis.summary)
    if (analysis.returnBlockStart) {
      lines.push(
        `Only edit inside return() (lines ${analysis.returnBlockStart}-${analysis.returnBlockEnd}) unless fixing imports.`
      )
    }
  }

  switch (mode) {
    case 'reduced_scope':
      lines.push(
        '',
        'Retry strategy #1: REDUCE SCOPE',
        '- find: max ~6 lines — one JSX element or attribute line',
        '- replace: only that element changed',
        '- Do not include parent wrappers or siblings'
      )
      break
    case 'line_range':
      lines.push(
        '',
        'Retry strategy #2: LINE-RANGE',
        '- Use lineStart, lineEnd, replace (narrow 3–8 line window)',
        '- targetKind: "line_range"',
        '- Fix only the broken lines from validation hint'
      )
      break
    case 'minimal_incremental':
      lines.push(
        '',
        'Retry strategy #3: MINIMAL INCREMENTAL',
        '- Single-line or single-tag find/replace only',
        '- Add or fix one closing tag / one prop / one import at a time'
      )
      break
    default:
      lines.push('', 'Use surgical find+replace with targetKind "jsx".')
  }

  const primary = details.find((d) => d.line != null) ?? details[0]
  if (primary?.line != null) {
    lines.push('', `Failure near line ${primary.line}:`)
    const snippet = before
      .split('\n')
      .slice(Math.max(0, primary.line - 4), primary.line + 3)
      .map((text, i) => {
        const n = Math.max(1, primary.line! - 3 + i)
        const mark = n === primary.line ? '>>' : '  '
        return `${mark} ${n}| ${text}`
      })
      .join('\n')
    lines.push(snippet)
    lines.push('', `Fix strategy: ${primary.hint ?? 'smallest find/replace at the marked line'}`)
  }

  lines.push('', 'All validation issues:')
  for (const d of details) {
    const loc = d.line != null ? ` (line ${d.line})` : ''
    lines.push(`- ${d.message}${loc}`)
    if (d.hint && d !== primary) lines.push(`  ${d.hint}`)
  }

  if (retryCount >= 2) {
    lines.push(
      '',
      'SCOPE LOCK: same region failed twice — do NOT widen. Change only the exact broken line/tag from the snippet above.'
    )
  }

  if (escalated) {
    lines.push(
      '',
      `Escalated after ${maxRetries} retries. File restored to snapshot. Ask user or fix one tag at a time.`
    )
  }

  return lines.join('\n')
}
