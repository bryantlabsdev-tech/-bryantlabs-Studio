import type { AgentPatch } from '@/types/agent'
import type { EditRetryMode } from '@/lib/agent/jsx-edit-strategy'
import { resolveEditPolicy, validationOptsFromPolicy } from '@/lib/agent/edit-policy'
import {
  countJsxSiblingRoots,
  isFullRegenerationStrategy,
  isReactFile,
  scorePatchMinimality,
} from '@/lib/agent/jsx-edit-strategy'
import { computeLineDiff } from '@/lib/agent/diff'
import { parseTsxOfficial, isTsxPath } from '@/lib/agent/tsx-official-parse'
import {
  analyzeJsxTagStack,
  buildValidatorComparisonLog,
  runHeuristicJsxValidation,
} from '@/lib/agent/patch-validate-heuristics'
import {
  isCalculatorUiObjective,
  normalizeCalculatorStylesheetContentDetailed,
  validateCalculatorAppTsx,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import { validateCalculatorFileRepair } from '@/lib/agent/calculator-ui-regression'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import {
  verifyImplementationCompleteness,
  formatImplementationIssues,
} from '@/lib/agent/implementation-verify'
import {
  containsPlaceholderScaffoldContent,
  PLACEHOLDER_OUTPUT_MESSAGE,
  PLACEHOLDER_SCAFFOLD_REJECTED_MESSAGE,
} from '@/lib/agent/scaffold-guard'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import {
  prepareCssContentForApply,
} from '@/lib/agent/full-regeneration/css-repair'

export type PatchIssueCode =
  | 'empty_content'
  | 'invalid_json'
  | 'duplicate_import'
  | 'jsx_unbalanced'
  | 'tsx_parse_error'
  | 'duplicate_react_key'
  | 'multiple_export_default'
  | 'missing_export_default'
  | 'unbalanced_parens'
  | 'unbalanced_braces'
  | 'unbalanced_fragment'
  | 'duplicate_props'
  | 'diff_too_large'
  | 'placeholder_scaffold'
  | 'incomplete_implementation'
  | 'calculator_ui_regression'
  | 'css_syntax_error'

export interface PatchValidationDetail {
  code: PatchIssueCode
  message: string
  line?: number
  hint?: string
  /** Official TypeScript parser outcome for this file */
  officialParse?: 'ok' | 'failed'
  /** Side-by-side parser vs heuristic debug log */
  comparisonNote?: string
}

export interface PatchValidationIssue {
  path: string
  message: string
  details: PatchValidationDetail[]
}

export interface PatchValidationResult {
  valid: AgentPatch[]
  rejected: PatchValidationIssue[]
}

export type PatchValidationMode = 'surgical' | 'regeneration'

/** Per-patch validation overrides (broad UI rebuild vs surgical edit). */
export interface PatchValidationOptions {
  beforeContent?: string
  /** Full-file replace on App.tsx / entry component */
  allowFullRewrite?: boolean
  /** Skip diff_too_large / minimality caps */
  allowLargeDiff?: boolean
  /** Skip multi-root JSX sibling scope check on changed hunks */
  allowMultiJsxRootChange?: boolean
  /** Force validation mode (overrides inference). */
  validationMode?: PatchValidationMode
  /** Edit strategy from tool loop / escalation. */
  editStrategy?: EditRetryMode
  /** Allow BLAI generic placeholder scaffold content (explicit user request only). */
  allowPlaceholderScaffold?: boolean
  /** User task objective — enables implementation completeness checks. */
  objective?: string
  /** Targeted TS repair on logic lines — skip JSX subtree/heuristic scope checks. */
  typescriptOnlyValidation?: boolean
}

export interface PatchValidationModeResolution {
  mode: PatchValidationMode
  reasons: string[]
  skippedChecks: string[]
}

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '')
}

/** Detect duplicate import lines (same module path). */
function findDuplicateImports(content: string): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  const seen = new Map<string, number>()
  const importRe = /^\s*import\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/gm
  let m: RegExpExecArray | null
  while ((m = importRe.exec(content)) !== null) {
    const spec = m[1]
    const line = content.slice(0, m.index).split('\n').length
    const count = (seen.get(spec) ?? 0) + 1
    seen.set(spec, count)
    if (count === 2) {
      issues.push({
        code: 'duplicate_import',
        message: `Duplicate import from '${spec}'`,
        line,
        hint: 'Remove the duplicate import line',
      })
    }
  }
  return issues
}

function validateJsonFile(path: string, content: string): PatchValidationDetail | null {
  if (!/\.json$/i.test(path)) return null
  try {
    JSON.parse(content)
    return null
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Invalid JSON'
    const lineMatch = msg.match(/position\s+(\d+)/i)
    let line: number | undefined
    if (lineMatch) {
      const pos = Number(lineMatch[1])
      line = content.slice(0, pos).split('\n').length
    }
    return {
      code: 'invalid_json',
      message: `Invalid JSON: ${msg}`,
      line,
      hint: 'Fix JSON syntax before applying',
    }
  }
}

function countDelimiterBalance(
  content: string,
  open: string,
  close: string
): { imbalance: number; line?: number } {
  let depth = 0
  let line = 1
  let worst = 0
  let worstLine = 1
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') line++
    if (content[i] === open) {
      depth++
      if (Math.abs(depth) > Math.abs(worst)) {
        worst = depth
        worstLine = line
      }
    } else if (content[i] === close) {
      depth--
      if (Math.abs(depth) > Math.abs(worst)) {
        worst = depth
        worstLine = line
      }
    }
  }
  return { imbalance: depth, line: worstLine }
}

function validateFragments(content: string): PatchValidationDetail | null {
  const opens = (content.match(/<>/g) ?? []).length
  const closes = (content.match(/<\/>/g) ?? []).length
  if (opens !== closes) {
    return {
      code: 'unbalanced_fragment',
      message: `Unbalanced JSX fragments (<> ${opens} vs </> ${closes})`,
      hint: 'Every <> needs a matching </>',
    }
  }
  return null
}

function validateDuplicateProps(content: string): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  const tagRe = /<([A-Za-z][\w.-]*)([^>]*?)>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(content)) !== null) {
    const attrs = m[2] ?? ''
    if (attrs.includes('/')) continue
    const names: string[] = []
    const propRe = /\b([a-zA-Z_][\w-]*)\s*=/g
    let pm: RegExpExecArray | null
    while ((pm = propRe.exec(attrs)) !== null) {
      names.push(pm[1])
    }
    const dup = names.filter((n, i) => names.indexOf(n) !== i)
    if (dup.length) {
      issues.push({
        code: 'duplicate_props',
        message: `Duplicate props on <${m[1]}>: ${[...new Set(dup)].join(', ')}`,
        line: content.slice(0, m.index).split('\n').length,
        hint: 'Remove duplicate attribute names',
      })
    }
  }
  return issues
}

function validateDelimiterBalance(content: string): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  const parens = countDelimiterBalance(content, '(', ')')
  if (parens.imbalance !== 0) {
    issues.push({
      code: 'unbalanced_parens',
      message: 'Unbalanced parentheses in file',
      line: parens.line,
      hint: 'Match every ( with )',
    })
  }
  const braces = countDelimiterBalance(content, '{', '}')
  if (braces.imbalance !== 0) {
    issues.push({
      code: 'unbalanced_braces',
      message: 'Unbalanced braces in file',
      line: braces.line,
      hint: 'Match every { with }',
    })
  }
  const frag = validateFragments(content)
  if (frag) issues.push(frag)
  return issues
}

/** Export / import structure — safe even when official TS parse succeeds. */
function validateTsxStructural(path: string, content: string): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  if (!isTsxPath(path)) return issues

  const exportDefault = content.match(/\bexport\s+default\b/g)?.length ?? 0
  if (exportDefault > 1) {
    issues.push({
      code: 'multiple_export_default',
      message: 'Multiple export default statements',
      hint: 'Keep a single export default per file',
    })
  }
  const isAppEntry = /(?:^|\/)app\.(tsx|jsx)$/i.test(path.replace(/\\/g, '/'))
  if (isAppEntry && exportDefault === 0) {
    issues.push({
      code: 'missing_export_default',
      message: 'App entry file must include export default',
      hint: 'Add: export default function App() { ... }',
    })
  }

  issues.push(...findDuplicateImports(content))

  const keyVals: string[] = []
  const keyRe = /\bkey\s*=\s*(?:\{([^}]+)\}|["']([^"']+)["'])/g
  let km: RegExpExecArray | null
  while ((km = keyRe.exec(content)) !== null) {
    const v = (km[1] ?? km[2] ?? '').trim()
    if (v) keyVals.push(v)
  }
  const dupKeys = keyVals.filter((k, i) => keyVals.indexOf(k) !== i)
  if (dupKeys.length) {
    issues.push({
      code: 'duplicate_react_key',
      message: `Duplicate React key(s): ${[...new Set(dupKeys)].slice(0, 3).join(', ')}`,
      hint: 'Use unique keys for sibling elements in lists',
    })
  }

  return issues
}

/**
 * TSX syntax via official parser. Heuristics never override a successful parse.
 */
function validateTsxSyntax(
  path: string,
  content: string,
  opts: { syntaxOnlyFullRewrite: boolean; logComparison: boolean }
): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  if (!isTsxPath(path)) return issues

  const official = parseTsxOfficial(path, content)
  const heuristic = runHeuristicJsxValidation(path, content)
  const comparisonNote = opts.logComparison
    ? buildValidatorComparisonLog({
        officialOk: official.ok,
        officialSummary: official.summary,
        officialDiagnostics: official.diagnostics,
        heuristic,
      })
    : undefined

  if (official.ok) {
    if (comparisonNote && heuristic.issues.length > 0) {
      console.info('[patch-validate]', path, comparisonNote)
    }
    return issues
  }

  for (const d of official.diagnostics) {
    issues.push({
      code: 'tsx_parse_error',
      message: d.message,
      line: d.line,
      hint: `TypeScript parser at ${d.line}:${d.column}${d.code != null ? ` (TS${d.code})` : ''}`,
      officialParse: 'failed',
      comparisonNote,
    })
  }

  if (!opts.syntaxOnlyFullRewrite) {
    for (const h of heuristic.issues) {
      issues.push({
        ...h,
        officialParse: 'failed',
        comparisonNote,
        hint: h.hint ? `${h.hint}\n\n${comparisonNote ?? ''}` : comparisonNote,
      })
    }
    issues.push(...validateDelimiterBalance(content))
    issues.push(...validateDuplicateProps(content))
  } else if (comparisonNote) {
    issues[0] = {
      ...issues[0],
      comparisonNote,
      hint: [issues[0]?.hint, comparisonNote].filter(Boolean).join('\n\n'),
    }
  }

  return issues
}

/** Reject React edits that touch multiple unrelated JSX subtrees in one step. */
function validateJsxSubtreeScope(
  before: string,
  after: string,
  path: string
): PatchValidationDetail | null {
  if (!isReactFile(path)) return null
  const diff = computeLineDiff(before, after)
  const changed = diff.filter((l) => l.type !== 'context').map((l) => l.content)
  if (!changed.length) return null

  const roots = countJsxSiblingRoots(changed.join('\n'))
  if (roots > 2) {
    return {
      code: 'jsx_unbalanced',
      message: `Edit touches ${roots} JSX sibling roots in one step`,
      hint: 'Split into separate edits — one JSX element or prop line per edit_file call',
    }
  }

  const official = parseTsxOfficial(path, after)
  if (official.ok) return null

  const stack = analyzeJsxTagStack(after)
  if (stack.unbalanced) {
    return {
      code: 'jsx_unbalanced',
      message: 'JSX tag nesting invalid after edit',
      line: stack.line,
      hint: stack.openTags.length
        ? `Fix closing tag for: ${stack.openTags.slice(-3).join(', ')}`
        : 'Match every opening tag with a closing tag',
    }
  }

  return null
}

export function broadRewriteAllowed(opts?: PatchValidationOptions): boolean {
  return Boolean(
    opts?.allowFullRewrite && opts?.allowLargeDiff && opts?.allowMultiJsxRootChange
  )
}

/** Choose surgical vs regeneration validation for a patch. */
export function resolvePatchValidationMode(
  patch: AgentPatch,
  opts?: PatchValidationOptions
): PatchValidationModeResolution {
  const skippedChecks: string[] = []
  const reasons: string[] = []

  if (opts?.validationMode) {
    reasons.push(`validationMode=${opts.validationMode}`)
    if (opts.validationMode === 'regeneration') {
      return {
        mode: 'regeneration',
        reasons,
        skippedChecks: [
          'jsx_sibling_roots',
          'diff_too_large',
          'partial_jsx_heuristics',
          'jsx_subtree_scope',
        ],
      }
    }
    return { mode: 'surgical', reasons, skippedChecks: [] }
  }

  const strategy = opts?.editStrategy ?? patch.producedByStrategy
  if (strategy && isFullRegenerationStrategy(strategy)) {
    reasons.push(`strategy=${strategy}`)
    return {
      mode: 'regeneration',
      reasons,
      skippedChecks: [
        'jsx_sibling_roots',
        'diff_too_large',
        'partial_jsx_heuristics',
        'jsx_subtree_scope',
      ],
    }
  }

  if (patch.kind === 'full_file') {
    reasons.push('patch.kind=full_file')
    return {
      mode: 'regeneration',
      reasons,
      skippedChecks: [
        'jsx_sibling_roots',
        'diff_too_large',
        'partial_jsx_heuristics',
        'jsx_subtree_scope',
      ],
    }
  }

  if (broadRewriteAllowed(opts)) {
    reasons.push('broad_rebuild_flags')
    return {
      mode: 'regeneration',
      reasons,
      skippedChecks: [
        'jsx_sibling_roots',
        'diff_too_large',
        'partial_jsx_heuristics',
        'jsx_subtree_scope',
      ],
    }
  }

  if (opts?.allowFullRewrite === true) {
    reasons.push('allowFullRewrite=true')
    return {
      mode: 'regeneration',
      reasons,
      skippedChecks: [
        'jsx_sibling_roots',
        'diff_too_large',
        'partial_jsx_heuristics',
        'jsx_subtree_scope',
      ],
    }
  }

  return { mode: 'surgical', reasons: ['default_surgical'], skippedChecks }
}

export function logPatchValidationMode(
  path: string,
  resolution: PatchValidationModeResolution
): void {
  const skipped =
    resolution.skippedChecks.length > 0
      ? ` skipped=[${resolution.skippedChecks.join(', ')}]`
      : ''
  console.info(
    `[patch-validate] ${path} mode=${resolution.mode} because ${resolution.reasons.join(', ')}${skipped}`
  )
}

export function formatRegenerationValidationFailure(
  path: string,
  details: PatchValidationDetail[]
): string {
  const parse = details.filter((d) => d.code === 'tsx_parse_error')
  const structural = details.filter(
    (d) =>
      d.code !== 'tsx_parse_error' &&
      d.code !== 'jsx_unbalanced' &&
      d.code !== 'diff_too_large'
  )
  if (parse.length) {
    return `Full regeneration failed: generated TSX for ${path} could not be validated.\n${parse.map((d) => d.message).join('; ')}`
  }
  if (structural.length) {
    return `Full regeneration failed: ${path} has structural issues.\n${structural.map((d) => d.message).join('; ')}`
  }
  return `Full regeneration failed: ${path} could not be validated.`
}

export function validatePatchDetailed(
  patch: AgentPatch,
  opts?: PatchValidationOptions
): PatchValidationDetail[] {
  const issues: PatchValidationDetail[] = []
  const content = stripAnsi(patch.content ?? '')
  const path = patch.path.replace(/\\/g, '/')
  const modeResolution = resolvePatchValidationMode(patch, opts)
  const regeneration = modeResolution.mode === 'regeneration'
  logPatchValidationMode(path, modeResolution)
  const syntaxOnly = regeneration

  if (patch.action !== 'delete' && !content.trim()) {
    issues.push({ code: 'empty_content', message: 'Empty file content' })
    return issues
  }

  if (
    !opts?.allowPlaceholderScaffold &&
    containsPlaceholderScaffoldContent(content)
  ) {
    issues.push({
      code: 'placeholder_scaffold',
      message: PLACEHOLDER_OUTPUT_MESSAGE,
      hint: PLACEHOLDER_SCAFFOLD_REJECTED_MESSAGE,
    })
    return issues
  }

  if (opts?.objective && !opts.allowPlaceholderScaffold) {
    const impl = verifyImplementationCompleteness({
      content,
      before: opts.beforeContent ?? patch.beforeContent ?? '',
      objective: opts.objective,
      path,
      allowScaffold: opts.allowPlaceholderScaffold,
    })
    if (!impl.ok) {
      const placeholder = impl.issues.some((i) => i.code === 'placeholder_scaffold')
      issues.push({
        code: placeholder ? 'placeholder_scaffold' : 'incomplete_implementation',
        message: impl.failureMessage ?? formatImplementationIssues(impl.issues),
        hint: 'Restore the previous file or retry with a narrower edit.',
      })
      return issues
    }
  }

  const beforeForRepair = opts?.beforeContent ?? patch.beforeContent ?? ''
  if (opts?.objective && isCalculatorUiObjective(opts.objective)) {
    if (isMainAppEntryPath(path)) {
      const contract = validateCalculatorAppTsx(content, { rawContent: beforeForRepair || content })
      if (!contract.ok) {
        issues.push({
          code: 'calculator_ui_regression',
          message: contract.errors.join('; '),
          hint: 'Use calc-shell, calc-display, calc-grid, calc-btn, import ./index.css, keyboard + backspace.',
        })
        return issues
      }
    }
    if (isStylesheetPath(path)) {
      const cssNorm = normalizeCalculatorStylesheetContentDetailed(content).content
      const contract = validateCalculatorIndexCss(cssNorm)
      if (!contract.ok) {
        issues.push({
          code: 'calculator_ui_regression',
          message: contract.errors.join('; '),
          hint: 'Raw CSS only with .calc-shell, .calc-grid { display: grid }, .calc-btn min-height 44px, @media.',
        })
        return issues
      }
    }
  }

  if (opts?.objective && beforeForRepair.trim()) {
    const calcRepair = validateCalculatorFileRepair({
      path,
      before: beforeForRepair,
      after: content,
      objective: opts.objective,
    })
    if (!calcRepair.ok) {
      issues.push({
        code: 'calculator_ui_regression',
        message: calcRepair.errors.join('; '),
        hint: 'Keep calc-shell, calc-display, calc-grid, calc-btn, and responsive @media rules.',
      })
      return issues
    }
  }

  const jsonErr = validateJsonFile(path, content)
  if (jsonErr) issues.push(jsonErr)

  if (isStylesheetPath(path)) {
    const prep = prepareCssContentForApply(content)
    if (!prep.ok) {
      for (const issue of prep.issues) {
        issues.push({
          code: 'css_syntax_error',
          message: issue.message,
          line: issue.line,
          hint: issue.snippet ?? (issue.token ? `token: ${issue.token}` : undefined),
        })
      }
    }
    return issues
  }

  if (isTsxPath(path)) {
    issues.push(
      ...validateTsxSyntax(path, content, {
        syntaxOnlyFullRewrite: syntaxOnly,
        logComparison: true,
      })
    )
    issues.push(...validateTsxStructural(path, content))

    if (regeneration) {
      /* Regeneration: official parser + structural checks only — no surgical heuristics. */
    } else {
      const official = parseTsxOfficial(path, content)
      if (official.ok) {
        const heuristic = runHeuristicJsxValidation(path, content)
        if (heuristic.issues.length > 0) {
          const note = buildValidatorComparisonLog({
            officialOk: true,
            officialSummary: official.summary,
            officialDiagnostics: [],
            heuristic,
          })
          console.info('[patch-validate] official parse OK; heuristics skipped for', path, note)
        }
      }
    }
  } else {
    issues.push(...findDuplicateImports(content))
  }

  const before = opts?.beforeContent ?? patch.beforeContent ?? ''
  if (!regeneration && !opts?.typescriptOnlyValidation) {
    if (before && !opts?.allowMultiJsxRootChange) {
      const subtree = validateJsxSubtreeScope(before, content, path)
      if (subtree) issues.push(subtree)
    }
    if (before && isReactFile(path) && !opts?.allowLargeDiff) {
      const minimality = scorePatchMinimality(before, content, path)
      if (minimality.tooLarge) {
        issues.push({
          code: 'diff_too_large',
          message: `Edit too large (${minimality.changedLines} changed lines, ${Math.round(minimality.changeRatio * 100)}% of file)`,
          hint: 'Use smaller find/replace — do not rewrite the whole component',
        })
      }
    }
  }

  return issues
}

export interface ValidatePatchBatchOptions {
  /** Task objective — enables broad-rebuild validation at apply time (must match edit_file). */
  objective?: string
  editStrategy?: EditRetryMode
  validationMode?: PatchValidationMode
}

export function resolveValidationOptionsFromContext(
  patch: AgentPatch,
  ctx?: ValidatePatchBatchOptions
): PatchValidationOptions {
  const beforeContent = patch.beforeContent ?? undefined
  const path = patch.path.replace(/\\/g, '/')
  const objective = ctx?.objective

  const base: PatchValidationOptions = {
    beforeContent,
    editStrategy: ctx?.editStrategy ?? patch.producedByStrategy,
    validationMode: ctx?.validationMode,
  }

  if (ctx?.validationMode === 'regeneration' || isFullRegenerationStrategy(base.editStrategy)) {
    return {
      ...base,
      allowFullRewrite: true,
      allowLargeDiff: true,
      allowMultiJsxRootChange: true,
      validationMode: 'regeneration',
    }
  }

  if (patch.kind === 'full_file') {
    return {
      ...base,
      allowFullRewrite: true,
      allowLargeDiff: true,
      allowMultiJsxRootChange: true,
      validationMode: 'regeneration',
    }
  }

  if (objective?.trim()) {
    const policy = resolveEditPolicy({ objective })
    const fromPolicy = validationOptsFromPolicy(path, policy, objective, base)
    if (
      isFullRegenerationStrategy(fromPolicy.editStrategy) ||
      (fromPolicy.allowFullRewrite &&
        fromPolicy.allowLargeDiff &&
        fromPolicy.allowMultiJsxRootChange) ||
      fromPolicy.allowFullRewrite
    ) {
      return {
        ...fromPolicy,
        ...base,
        validationMode: 'regeneration',
      }
    }
    return { ...fromPolicy, ...base }
  }

  if (isFullRegenerationStrategy(patch.producedByStrategy)) {
    return {
      ...base,
      allowFullRewrite: true,
      allowLargeDiff: true,
      allowMultiJsxRootChange: true,
      validationMode: 'regeneration',
    }
  }

  return base
}

function validationOptsForApply(
  patch: AgentPatch,
  opts?: ValidatePatchBatchOptions
): PatchValidationOptions {
  return resolveValidationOptionsFromContext(patch, opts)
}

/** Validate patches before writing to disk. Rejects clearly broken edits. */
export function validatePatchBatch(
  patches: AgentPatch[],
  opts?: ValidatePatchBatchOptions
): PatchValidationResult {
  const valid: AgentPatch[] = []
  const rejected: PatchValidationIssue[] = []

  for (const patch of patches) {
    let patchToValidate = patch
    if (isStylesheetPath(patch.path)) {
      const prep = prepareCssContentForApply(patch.content)
      if (!prep.ok) {
        rejected.push({
          path: patch.path,
          message: prep.issues.map((i) => i.message).join('; ') || 'Invalid CSS',
          details: prep.issues.map((i) => ({
            code: 'css_syntax_error' as const,
            message: i.message,
            line: i.line,
            hint: i.snippet,
          })),
        })
        continue
      }
      if (prep.content !== patch.content) {
        patchToValidate = { ...patch, content: prep.content }
      }
    }

    const details = validatePatchDetailed(
      patchToValidate,
      validationOptsForApply(patchToValidate, opts)
    )
    if (details.length > 0) {
      rejected.push({
        path: patch.path,
        message: details.map((d) => d.message).join('; '),
        details,
      })
    } else {
      valid.push(patchToValidate)
    }
  }

  return { valid, rejected }
}

// Re-export for callers that used stack helpers from this module
export { analyzeJsxTagStack, findJsxImbalanceLine } from '@/lib/agent/patch-validate-heuristics'
