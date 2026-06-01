import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { buildBroadUiFullContentStrictRetryPrompt } from '@/lib/agent/broad-ui-full-content-retry'
import { sanitizeAndExtractTsx } from '@/lib/agent/full-regeneration/sanitize'
import { formatOfficialDiagnostics } from '@/lib/agent/full-regeneration/validate'
import {
  containsPlaceholderScaffoldContent,
} from '@/lib/agent/scaffold-guard'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { prepareAppEntryDeclarations } from '@/lib/agent/app-tsx-declarations'
import { hasDefaultExport, jsxTagsBalanced } from '@/lib/agent/run-created-component-edit'
import { detectForbiddenAppJsxTags } from '@/lib/agent/app-tsx-generation-rules'

const APP_PLACEHOLDER_COMMENT_RE =
  /add\s+calculator\s+ui\s+components\s+here|implement\s+(?:your\s+)?ui\s+here|replace\s+with\s+your\s+implementation|wire\s+up\s+from\s+your\s+prompt/i

/** True when body is JSX/markup without a complete App module wrapper. */
function splitLeadingImports(source: string): { imports: string; body: string } {
  const lines = source.trim().split('\n')
  const imports: string[] = []
  const body: string[] = []
  for (const line of lines) {
    if (/^\s*import\s+/.test(line) && body.length === 0) {
      imports.push(line)
    } else {
      body.push(line)
    }
  }
  return {
    imports: imports.join('\n'),
    body: body.join('\n').trim(),
  }
}

/** True when body is JSX/markup without a complete App module wrapper. */
export function looksLikeJsxOnlyAppBody(content: string): boolean {
  const t = content.trim()
  if (!t) return false
  if (/export\s+default\s+function\s+App\s*\(/i.test(t)) return false
  if (/^export\s+default\s+/m.test(t)) return false
  if (/^function\s+App\s*\(/m.test(t)) return false
  const { body } = splitLeadingImports(t)
  return /^</.test(body) || /^<>/.test(body)
}

function formatReturnJsx(jsx: string): string {
  const trimmed = jsx.trim()
  if (!trimmed) return 'null'
  if (/^\(/.test(trimmed)) return trimmed
  const lines = trimmed.split('\n')
  if (lines.length === 1) return `(${trimmed})`
  return `(\n${lines.map((l) => (l ? `    ${l}` : l)).join('\n')}\n  )`
}

/** Wrap JSX-only model output in a complete App.tsx module. */
export function wrapJsxOnlyAsAppModule(raw: string): { content: string; wrapped: boolean } {
  if (!looksLikeJsxOnlyAppBody(raw)) {
    return { content: raw, wrapped: false }
  }

  const sanitized = sanitizeAndExtractTsx(raw)
  const { imports, body } = splitLeadingImports(sanitized.content)
  const importBlock = imports
    ? `${imports}\n\n`
    : "import { useState } from 'react'\n\n"
  const returnJsx = formatReturnJsx(body)
  const module = `${importBlock}export default function App() {
  return ${returnJsx}
}
`
  return { content: module, wrapped: true }
}

export function detectAppPlaceholderIssues(content: string): string[] {
  const errors: string[] = []
  if (containsPlaceholderScaffoldContent(content)) {
    errors.push('Placeholder scaffold text detected — implement a real calculator UI.')
  }
  if (APP_PLACEHOLDER_COMMENT_RE.test(content)) {
    errors.push('Placeholder comment detected — remove stub comments and implement real UI.')
  }
  const returnMatch = content.match(/return\s*\(\s*([\s\S]*?)\s*\)\s*;?\s*\}/)
  if (returnMatch) {
    const inner = returnMatch[1]!
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .trim()
    if (!inner || /^null$/i.test(inner)) {
      errors.push('App return is empty — provide real JSX UI, not a stub.')
    }
    if (/^\/\*[\s\S]*\*\/\s*$/.test(returnMatch[1]!.trim())) {
      errors.push('Return block is only a comment — implement real JSX UI.')
    }
  }
  return errors
}

export interface AppEntryTsxFullContentValidation {
  ok: boolean
  content: string
  errors: string[]
  steps: string[]
  wrappedJsxOnly: boolean
}

/** Normalize, wrap JSX-only bodies, and validate App.tsx fullContent before apply. */
export function validateAppEntryTsxFullContent(
  path: string,
  rawContent: string
): AppEntryTsxFullContentValidation {
  const steps: string[] = []
  const errors: string[] = []

  if (!isAppEntryFile(path)) {
    const pre = preflightTsxForWrite(path, rawContent)
    return {
      ok: pre.validation.ok,
      content: pre.content,
      errors: pre.validation.ok ? [] : [`TSX parse failed: ${formatOfficialDiagnostics(pre.validation)}`],
      steps: pre.steps,
      wrappedJsxOnly: false,
    }
  }

  let content = rawContent
  const wrapped = wrapJsxOnlyAsAppModule(content)
  content = wrapped.content
  if (wrapped.wrapped) steps.push('wrapped_jsx_only_as_app_module')

  const decl = prepareAppEntryDeclarations(content)
  content = decl.content
  steps.push(...decl.steps)
  if (decl.errors.length) {
    errors.push(...decl.errors)
    return {
      ok: false,
      content,
      errors,
      steps,
      wrappedJsxOnly: wrapped.wrapped,
    }
  }

  const pre = preflightTsxForWrite(path, content)
  content = pre.content
  steps.push(...pre.steps)

  const declAfterPreflight = prepareAppEntryDeclarations(content)
  content = declAfterPreflight.content
  steps.push(...declAfterPreflight.steps)
  if (declAfterPreflight.errors.length) {
    errors.push(...declAfterPreflight.errors)
    return {
      ok: false,
      content,
      errors,
      steps,
      wrappedJsxOnly: wrapped.wrapped,
    }
  }

  if (!hasDefaultExport(content)) {
    errors.push(
      'Missing export default function App() — return the entire src/App.tsx file, not JSX only.'
    )
  }

  const jsx = jsxTagsBalanced(content)
  if (!jsx.ok) {
    errors.push(jsx.detail ?? 'JSX tags are not balanced.')
  }

  if (!pre.validation.ok) {
    errors.push(`TSX parse failed: ${formatOfficialDiagnostics(pre.validation)}`)
  }

  errors.push(...detectAppPlaceholderIssues(content))
  errors.push(...detectForbiddenAppJsxTags(content))

  return {
    ok: errors.length === 0,
    content,
    errors,
    steps,
    wrappedJsxOnly: wrapped.wrapped,
  }
}

export function buildAppEntryTsxFullContentRetryPrompt(
  path: string,
  errors: string[]
): string {
  return buildBroadUiFullContentStrictRetryPrompt({ path, errors })
}
