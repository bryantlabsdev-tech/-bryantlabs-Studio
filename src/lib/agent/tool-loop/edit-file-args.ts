import type { EditPolicy } from '@/lib/agent/edit-policy'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import {
  buildBroadUiFullContentStrictRetryPrompt,
  emitBroadUiFullContentRetryDiagnostics,
} from '@/lib/agent/broad-ui-full-content-retry'
import { requiresBroadUiFullContentForm } from '@/lib/agent/broad-ui-edit-prompt'
import {
  buildTargetedTsRepairRetryPrompt,
  parseTargetedRepairContext,
  requiresTargetedSurgicalOnlyEdit,
  stripTargetedSurgicalEditArgs,
} from '@/lib/agent/targeted-surgical-edit'

export {
  buildTargetedTsRepairRetryPrompt,
  requiresTargetedSurgicalOnlyEdit,
  stripTargetedSurgicalEditArgs,
} from '@/lib/agent/targeted-surgical-edit'

export {
  buildBroadUiFullContentPathReminder,
  requiresBroadUiFullContentForm,
} from '@/lib/agent/broad-ui-edit-prompt'

/** Canonical edit_file shapes — no mixed/partial variants. */
export type EditFileForm = 'find_replace' | 'full_content'

export interface EditFileRepairResult {
  args: Record<string, unknown>
  repairs: string[]
}

export const EDIT_FILE_TURN_REMINDER_SURGICAL = `edit_file SCHEMA (every edit — pick exactly ONE):
A) { "path": "src/File.tsx", "find": "exact text from file", "replace": "smallest change", "summary": "…" }
B) { "path": "src/File.tsx", "fullContent": "…", "summary": "…" } — new files only; NEVER on .tsx/.jsx unless allowFullRewrite
React: use A only — 1–6 line find, one JSX element at a time. No fullContent.`

/** @deprecated Use buildEditFileTurnReminder — kept for imports expecting surgical default. */
export const EDIT_FILE_TURN_REMINDER = EDIT_FILE_TURN_REMINDER_SURGICAL

function failBroadUiFullContent(
  path: string,
  reason: string
): EditFileValidationResult {
  return {
    ok: false,
    message: buildBroadUiFullContentStrictRetryPrompt({ path, errors: [reason] }),
  }
}

/** Per-file or run-level edit_file schema reminder (no contradictory surgical rules on broad UI). */
export function buildEditFileTurnReminder(
  policy?: FileEditPolicyResolution | null
): string {
  if (policy && requiresBroadUiFullContentForm(policy)) {
    return buildBroadUiFullContentStrictRetryPrompt({ path: policy.path })
  }
  return EDIT_FILE_TURN_REMINDER_SURGICAL
}

/** Tool-loop user turn reminder when the run uses broad UI rebuild policy. */
export function buildEditFileTurnReminderForRun(
  editPolicy?: EditPolicy,
  focusPath = 'src/App.tsx'
): string {
  if (editPolicy?.kind === 'error_fix' || editPolicy?.kind === 'iterative_enhancement') {
    return EDIT_FILE_TURN_REMINDER_SURGICAL
  }
  if (editPolicy?.kind === 'broad_rebuild') {
    return buildBroadUiFullContentStrictRetryPrompt({ path: focusPath })
  }
  return EDIT_FILE_TURN_REMINDER_SURGICAL
}

const FENCE_RE = /^```[\w]*\n?|\n?```$/g

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function trimStr(v: unknown): string {
  return str(v).trim()
}

/** Strip markdown fences and fix common model JSON string mistakes. */
export function sanitizeEditString(raw: string): { value: string; repaired: boolean } {
  let value = raw
  let repaired = false
  const trimmed = value.trim()
  if (trimmed.startsWith('```')) {
    value = trimmed.replace(FENCE_RE, '').trim()
    repaired = true
  }
  if (value.includes('\\n') && !value.includes('\n')) {
    const unescaped = value.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"')
    if (unescaped !== value) {
      value = unescaped
      repaired = true
    }
  }
  return { value, repaired }
}

function pickPath(source: Record<string, unknown>): string {
  for (const key of ['path', 'file', 'filepath', 'file_path', 'filePath', 'target', 'filename']) {
    const v = source[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return ''
}

/**
 * Repair model args before schema validation.
 * Maps legacy keys, strips fences, resolves mixed variants.
 */
export function repairEditFileArgs(args: Record<string, unknown>): EditFileRepairResult {
  const repairs: string[] = []
  const out: Record<string, unknown> = { ...args }

  const path = pickPath(out)
  if (path && !out.path) {
    out.path = path
    repairs.push('mapped path alias → path')
  }

  if (!out.find && typeof out.old_string === 'string') {
    out.find = out.old_string
    repairs.push('old_string → find')
  }
  if (out.replace === undefined && typeof out.new_string === 'string') {
    out.replace = out.new_string
    repairs.push('new_string → replace')
  }
  if (!out.find && typeof out.search === 'string') {
    out.find = out.search
    repairs.push('search → find')
  }
  if (!out.summary && typeof out.description === 'string') {
    out.summary = out.description
  }

  for (const key of ['find', 'replace', 'fullContent', 'content'] as const) {
    const v = out[key]
    if (typeof v !== 'string' || !v.trim()) continue
    const altKey = key === 'content' ? 'fullContent' : key
    const { value, repaired } = sanitizeEditString(v)
    if (repaired) repairs.push(`sanitized ${altKey} (fences/escapes)`)
    if (key === 'content') out.fullContent = value
    else out[key] = value
  }

  if (!out.fullContent && typeof out.content === 'string' && !trimStr(out.find)) {
    out.fullContent = out.content
    repairs.push('content → fullContent')
  }

  const hasFind = trimStr(out.find).length > 0
  const hasFull = trimStr(out.fullContent).length > 0

  if (hasFind && hasFull) {
    delete out.fullContent
    delete out.content
    repairs.push('removed fullContent — find+replace takes precedence')
  }

  if (
    typeof out.lineStart === 'number' &&
    typeof out.lineEnd === 'number' &&
    trimStr(out.replace) &&
    !hasFind
  ) {
    repairs.push('lineStart/lineEnd present — will convert to find+replace at apply time')
  }

  const stripKeys = [
    'old_string',
    'new_string',
    'search',
    'content',
    'file',
    'filepath',
    'file_path',
    'filePath',
    'target',
    'filename',
    'description',
  ]
  for (const k of stripKeys) {
    if (k in out && k !== 'path') delete out[k]
  }

  return { args: out, repairs }
}

export type EditFileValidationResult =
  | { ok: true; form: EditFileForm; args: Record<string, unknown> }
  | { ok: false; message: string }

/**
 * Strict schema: exactly form A OR form B.
 * lineStart/lineEnd allowed only with replace (converted before patch build).
 */
/** Compact args summary for edit-policy diagnostics (no file bodies). */
export function summarizeEditFileArgsForPolicy(args: Record<string, unknown>): string {
  const hasFind = typeof args.find === 'string' && args.find.trim().length > 0
  const hasReplace = typeof args.replace === 'string' && args.replace.trim().length > 0
  const hasFull =
    (typeof args.fullContent === 'string' && args.fullContent.trim().length > 0) ||
    (typeof args.content === 'string' && args.content.trim().length > 0)
  const allowFullRewrite = args.allowFullRewrite === true
  return (
    `hasFind=${hasFind} hasReplace=${hasReplace} hasFullContent=${hasFull} ` +
    `allowFullRewrite=${allowFullRewrite}`
  )
}

export function validateEditFileForm(
  args: Record<string, unknown>,
  opts?: {
    path?: string
    isNewFile?: boolean
    /** Run-created .tsx — require form B (fullContent only). */
    requireFullContentOnly?: boolean
    /** Resolved per-file edit policy (overrides legacy flags). */
    fileEditPolicy?: FileEditPolicyResolution
    /** Targeted TS repair — reject fullContent before other validation. */
    isTargetedRepair?: boolean
    objective?: string
  }
): EditFileValidationResult {
  const path = trimStr(args.path)
  if (!path) {
    return {
      ok: false,
      message:
        'edit_file requires "path". Example A: { "path": "src/App.tsx", "find": "…", "replace": "…", "summary": "…" }',
    }
  }

  const find = str(args.find)
  const hasFind = find.length > 0
  const replaceStr = typeof args.replace === 'string' ? trimStr(args.replace) : ''
  const hasReplace = replaceStr.length > 0
  const fullContent = trimStr(args.fullContent)
  const hasFull = fullContent.length > 0
  const lineRange =
    typeof args.lineStart === 'number' &&
    typeof args.lineEnd === 'number' &&
    trimStr(args.replace).length > 0

  const react = isReactFile(path)
  const isNew = opts?.isNewFile ?? false
  const policy = opts?.fileEditPolicy
  const targetedOnly = requiresTargetedSurgicalOnlyEdit(
    policy,
    opts?.isTargetedRepair === true
  )

  if (targetedOnly) {
    const ctx = parseTargetedRepairContext(opts?.objective)
    if (hasFull || args.allowFullRewrite === true) {
      return {
        ok: false,
        message: buildTargetedTsRepairRetryPrompt({
          line: ctx.line,
          tsCode: ctx.tsCode ?? policy?.reason?.match(/TS\d{4}/)?.[0],
          variableName: ctx.variableName,
          parameterName: ctx.parameterName,
          message: ctx.message,
        }),
      }
    }
  }

  const requireFullOnly =
    policy?.requireFullContentOnly === true || opts?.requireFullContentOnly === true
  const allowFullOnReact =
    policy?.allowFullContentOnReact === true ||
    policy?.selectedPolicy === 'fullContentOnly'
  const allowFullRewriteFlag =
    policy?.allowFullRewrite === true || allowFullOnReact

  if (requiresBroadUiFullContentForm(policy)) {
    if ((hasFind || hasReplace || lineRange) && !hasFull && args.progressionCoerced !== true) {
      return failBroadUiFullContent(
        path,
        'find and replace are not allowed for this broad UI rebuild — use fullContent only.'
      )
    }
    if (hasFind && hasReplace && !hasFull) {
      return failBroadUiFullContent(path, 'Submit fullContent for the entire file, not find+replace.')
    }
  }

  if (hasFind && !hasReplace && !hasFull && !lineRange) {
    if (requiresBroadUiFullContentForm(policy)) {
      return failBroadUiFullContent(path, 'find without fullContent is not allowed — use fullContent only.')
    }
    return {
      ok: false,
      message:
        `replace is required when find is provided on "${path}". ` +
        `Use form A: { "path": "${path}", "find": "…", "replace": "…", "summary": "…" } ` +
        `OR form B: { "path": "${path}", "fullContent": "…", "summary": "…" }.`,
    }
  }

  if (requireFullOnly) {
    if (hasFind || hasReplace || lineRange) {
      return {
        ok: false,
        message: isStylesheetPath(path)
          ? `Run-created stylesheet "${path}" requires fullContent or complete find+replace — not find alone.`
          : `Run-created component "${path}" requires form B (fullContent+summary only). find/replace is not allowed.`,
      }
    }
    if (!hasFull) {
      return {
        ok: false,
        message: isStylesheetPath(path)
          ? `Run-created stylesheet "${path}" requires fullContent (entire CSS file) or find+replace.`
          : `Run-created component "${path}" requires fullContent with the entire file body.`,
      }
    }
    return {
      ok: true,
      form: 'full_content',
      args: { ...args, path, fullContent, allowFullRewrite: true },
    }
  }

  if (hasFull && (hasFind || hasReplace || lineRange)) {
    return {
      ok: false,
      message:
        'Mixed edit_file form — use EITHER find+replace OR fullContent, never both. Prefer find+replace for surgical edits.',
    }
  }

  if (lineRange && (hasFind || hasFull)) {
    return {
      ok: false,
      message:
        'Mixed edit_file form — use lineStart+lineEnd+replace alone, or find+replace. Not both.',
    }
  }

  if (hasFull) {
    if (
      react &&
      !isNew &&
      !allowFullOnReact &&
      args.allowFullRewrite !== true
    ) {
      return {
        ok: false,
        message: `fullContent blocked on ${path} (.tsx/.jsx). Use find+replace on the smallest JSX fragment (form A).`,
      }
    }
    return {
      ok: true,
      form: 'full_content',
      args: {
        ...args,
        path,
        fullContent,
        ...(allowFullRewriteFlag ? { allowFullRewrite: true } : {}),
      },
    }
  }

  if (lineRange) {
    const lineStart = args.lineStart as number
    const lineEnd = args.lineEnd as number
    if (lineEnd < lineStart) {
      return {
        ok: false,
        message: 'lineEnd must be >= lineStart for line-range edits.',
      }
    }
    if (lineEnd - lineStart > 14) {
      return {
        ok: false,
        message: 'Line range too wide — max 14 lines. Use a smaller window or surgical find+replace.',
      }
    }
    return { ok: true, form: 'find_replace', args: { ...args, path } }
  }

  if (hasFind && hasReplace) {
    if (requiresBroadUiFullContentForm(policy)) {
      return failBroadUiFullContent(path, 'find+replace is not allowed — return fullContent for the entire file.')
    }
    return {
      ok: true,
      form: 'find_replace',
      args: { ...args, path, find, replace: replaceStr },
    }
  }

  if (requiresBroadUiFullContentForm(policy)) {
    return {
      ok: false,
      message: buildBroadUiFullContentStrictRetryPrompt({
        path,
        errors: ['No fullContent provided — return the entire file in fullContent.'],
      }),
    }
  }

  if (targetedOnly) {
    const ctx = parseTargetedRepairContext(opts?.objective)
    return {
      ok: false,
      message: buildTargetedTsRepairRetryPrompt({
        line: ctx.line,
        tsCode: ctx.tsCode,
        variableName: ctx.variableName,
        parameterName: ctx.parameterName,
        message: ctx.message,
      }),
    }
  }

  return {
    ok: false,
    message: `edit_file on "${path}" requires form A (find+replace+summary) or form B (fullContent+summary). Example A: { "path": "${path}", "find": "copy from read_file", "replace": "…", "summary": "…" }`,
  }
}

/** Convert line-range args to find+replace using file content. */
export function canonicalizeEditFileForPatch(
  args: Record<string, unknown>,
  before: string
): Record<string, unknown> {
  const out = { ...args }
  const find = trimStr(out.find)
  const replace = typeof out.replace === 'string' ? out.replace : undefined

  if (
    find ||
    !replace ||
    typeof out.lineStart !== 'number' ||
    typeof out.lineEnd !== 'number'
  ) {
    return out
  }

  const lines = before.split('\n')
  const start = Math.max(0, out.lineStart - 1)
  const end = Math.min(lines.length, out.lineEnd)
  if (start >= end) return out

  out.find = lines.slice(start, end).join('\n')
  out.replace = replace
  delete out.lineStart
  delete out.lineEnd
  out.targetKind = out.targetKind ?? 'line_range'
  return out
}

export function editFileValidationRetryMessage(
  message: string,
  repairs?: string[],
  fileEditPolicy?: FileEditPolicyResolution | null,
  path?: string,
  onDiagnostic?: (line: string) => void,
  opts?: { isTargetedRepair?: boolean; objective?: string }
): string {
  const policy = fileEditPolicy ?? undefined
  const resolvedPath = path ?? policy?.path
  if (
    opts?.isTargetedRepair &&
    requiresTargetedSurgicalOnlyEdit(policy, true)
  ) {
    const ctx = parseTargetedRepairContext(opts.objective)
    if (
      message.includes('TARGETED TYPESCRIPT REPAIR FAILED') ||
      message.includes('Targeted TypeScript repair.')
    ) {
      return message
    }
    return buildTargetedTsRepairRetryPrompt({
      line: ctx.line,
      tsCode: ctx.tsCode,
      variableName: ctx.variableName,
      parameterName: ctx.parameterName,
      message: ctx.message,
    })
  }
  if (requiresBroadUiFullContentForm(policy) && resolvedPath) {
    emitBroadUiFullContentRetryDiagnostics(resolvedPath, onDiagnostic)
    const errors: string[] = []
    const generic =
      /\bform\s+A\b/i.test(message) ||
      /find\+replace\+summary/i.test(message) ||
      /Example A:/i.test(message) ||
      /Use form A:/i.test(message)
    if (message.trim() && !generic) {
      errors.push(message.replace(/\n/g, ' ').trim())
    }
    if (repairs?.length) {
      errors.push(`Auto-repairs: ${repairs.join('; ')}`)
    }
    return buildBroadUiFullContentStrictRetryPrompt({ path: resolvedPath, errors })
  }
  const repairNote =
    repairs?.length ? `\nAuto-repairs applied: ${repairs.join('; ')}.` : ''
  const reminder = buildEditFileTurnReminder(fileEditPolicy)
  return `${message}${repairNote}\n\n${reminder}\nReturn corrected JSON — do not mix forms.`
}
