import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { formatOfficialDiagnostics } from '@/lib/agent/full-regeneration/validate'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface RunCreatedFullContentValidation {
  ok: boolean
  content: string
  errors: string[]
  preflightSteps: string[]
}

function trimStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/** Run-created .tsx/.jsx component files (not CSS). */
export function isRunCreatedReactComponent(path: string, isRunCreatedFile: boolean): boolean {
  if (!isRunCreatedFile) return false
  return isReactFile(path) && /\.(tsx|jsx)$/i.test(normalizeRepoPath(path))
}

export function componentNameFromPath(path: string): string {
  const base = normalizeRepoPath(path).split('/').pop() ?? 'Component'
  return base.replace(/\.(tsx|jsx)$/i, '') || 'Component'
}

/** Minimal valid template shown to the model on retry. */
export function buildRunCreatedFullContentTemplate(componentName: string): string {
  return `export default function ${componentName}() {
  return <button type="button">Test Button</button>
}
`
}

export type RunCreatedFormEnforceResult =
  | { ok: true; args: Record<string, unknown>; fullContent: string }
  | { ok: false; message: string }

/**
 * Run-created React components: form B only (path + fullContent + summary).
 * Rejects find/replace and partial replace-only payloads.
 */
export function enforceRunCreatedComponentEditForm(
  args: Record<string, unknown>,
  path: string
): RunCreatedFormEnforceResult {
  const find = trimStr(args.find)
  const hasReplace = typeof args.replace === 'string' && trimStr(args.replace).length > 0
  const fullContent = trimStr(args.fullContent) || trimStr(args.content)

  if (find || (hasReplace && !fullContent)) {
    const name = componentNameFromPath(path)
    return {
      ok: false,
      message:
        `Run-created component "${path}" requires edit_file form B only (fullContent). ` +
        `find/replace is not allowed. Return { "path": "${path}", "fullContent": "…entire file…", "summary": "…" }. ` +
        `See template for ${name} in the retry prompt.`,
    }
  }

  if (!fullContent) {
    const name = componentNameFromPath(path)
    return {
      ok: false,
      message:
        `Run-created component "${path}" requires fullContent (entire file). ` +
        `Return only: { "path": "${path}", "fullContent": "…", "summary": "…" }. ` +
        `Example shape:\n${buildRunCreatedFullContentTemplate(name)}`,
    }
  }

  const summary = trimStr(args.summary) || 'Implement component'
  const next: Record<string, unknown> = {
    path,
    fullContent,
    summary,
    allowFullRewrite: true,
  }

  return { ok: true, args: next, fullContent }
}

/**
 * In .tsx, TypeScript generics with angle brackets are often parsed as JSX
 * (e.g. Record<string, number> → JSX element 'string').
 */
export function detectTsxGenericAngleBracketTrap(content: string): string | null {
  const traps: Array<{ re: RegExp; hint: string }> = [
    {
      re: /\bRecord\s*</,
      hint: 'Use a type alias with an index signature (type T = { [k: string]: number }) instead of Record<…>.',
    },
    {
      re: /\buseState\s*</,
      hint: 'Use useState(() => initial) or useState(initial as T) instead of useState<T>(…).',
    },
    {
      re: /\.reduce\s*</,
      hint: 'Type the accumulator in the callback instead of reduce<T>(…).',
    },
  ]
  for (const { re, hint } of traps) {
    if (re.test(content)) return hint
  }
  return null
}

/** Reject DOM interface names used as JSX tags (e.g. HTMLFormElement). */
export function detectInvalidJsxDomTypeTags(content: string): string | null {
  if (/<HTML[A-Za-z]*Element\b/.test(content)) {
    return (
      "JSX must use lowercase tags (<form>, <div>) — not HTML*Element types like HTMLFormElement."
    )
  }
  return null
}

/** Heuristic: every opening JSX tag has a closing tag (angle-bracket level). */
export function jsxTagsBalanced(content: string): { ok: boolean; detail?: string } {
  const tags = [...content.matchAll(/<\/?([A-Za-z][\w.-]*)\s*[^>]*\/?>/g)]
  const stack: string[] = []
  for (const m of tags) {
    const raw = m[0]!
    const name = m[1]!
    if (raw.startsWith('</')) {
      const open = stack.pop()
      if (open !== name) {
        return {
          ok: false,
          detail: `Mismatched JSX tag: expected </${open ?? '?'}> but saw </${name}>`,
        }
      }
      continue
    }
    if (raw.endsWith('/>') || /^<(br|hr|img|input|meta|link)\b/i.test(raw)) {
      continue
    }
    stack.push(name)
  }
  if (stack.length > 0) {
    return {
      ok: false,
      detail: `JSX element '${stack[stack.length - 1]}' has no corresponding closing tag`,
    }
  }
  return { ok: true }
}

export function hasDefaultExport(content: string): boolean {
  return /export\s+default\s+/.test(content)
}

export function validateRunCreatedFullContent(
  path: string,
  rawContent: string
): RunCreatedFullContentValidation {
  const errors: string[] = []
  const pre = preflightTsxForWrite(path, rawContent)

  if (!hasDefaultExport(pre.content)) {
    errors.push('Missing export default (component must include export default function … or export default …).')
  }

  const domAlias = detectInvalidJsxDomTypeTags(pre.content)
  if (domAlias) errors.push(domAlias)

  const genericTrap = detectTsxGenericAngleBracketTrap(pre.content)
  if (genericTrap) errors.push(genericTrap)

  const jsx = jsxTagsBalanced(pre.content)
  if (!jsx.ok) {
    errors.push(jsx.detail ?? 'JSX tags are not balanced.')
  }

  if (!pre.validation.ok) {
    errors.push(`TSX parse failed: ${formatOfficialDiagnostics(pre.validation)}`)
  }

  return {
    ok: errors.length === 0,
    content: pre.content,
    errors,
    preflightSteps: pre.steps,
  }
}

export function buildRunCreatedFullContentRetryPrompt(opts: {
  path: string
  errors: string[]
  retryCount?: number
  strict?: boolean
}): string {
  const name = componentNameFromPath(opts.path)
  const template = buildRunCreatedFullContentTemplate(name)
  const lines = [
    'RUN-CREATED REACT COMPONENT — fullContent ONLY',
    '',
    'Use edit_file form B (no find, no replace):',
    `{ "tool": "edit_file", "args": { "path": "${opts.path}", "fullContent": "<entire valid file>", "summary": "…" } }`,
    '',
    ...(opts.errors.length ? ['Validation failed:', ...opts.errors.map((e) => `- ${e}`), ''] : []),
    opts.strict || (opts.retryCount ?? 0) > 0
      ? 'Return ONLY fullContent for the entire file. Do not send find or replace.'
      : 'Provide the complete file in fullContent. Every JSX tag must be closed.',
    '',
    'Valid template (replace with your full implementation):',
    template.trimEnd(),
  ]
  return lines.join('\n')
}
