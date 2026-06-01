import { autoRepairTsx } from '@/lib/agent/full-regeneration/repair'
import {
  normalizeTsxLineEndings,
  sanitizeAndExtractTsx,
} from '@/lib/agent/full-regeneration/sanitize'
import { validateFullRegenTsx } from '@/lib/agent/full-regeneration/validate'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { wrapJsxOnlyAsAppModule } from '@/lib/agent/app-tsx-full-content'

export interface TsxPreflightResult {
  content: string
  steps: string[]
  validation: ReturnType<typeof validateFullRegenTsx>
}

function balanceParensHeuristic(content: string): { content: string; changed: boolean } {
  let open = 0
  let close = 0
  for (const ch of content) {
    if (ch === '(') open++
    if (ch === ')') close++
  }
  if (open > close && open - close <= 4) {
    return { content: content + ')'.repeat(open - close), changed: true }
  }
  return { content, changed: false }
}

/** Remove prose / stray tokens after the closing brace of export default function App. */
export function trimStrayAfterAppModule(content: string): { content: string; changed: boolean } {
  const match = content.match(/export\s+default\s+function\s+App\s*\([^)]*\)\s*\{/)
  if (!match || match.index == null) {
    return trimStrayAfterLastBrace(content)
  }
  let depth = 1
  let i = match.index + match[0].length
  while (i < content.length && depth > 0) {
    const ch = content[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    i++
  }
  if (depth !== 0) return { content, changed: false }
  const trimmed = content.slice(0, i).trimEnd() + '\n'
  return { content: trimmed, changed: trimmed.length !== content.length }
}

function trimStrayAfterLastBrace(content: string): { content: string; changed: boolean } {
  let depth = 0
  let lastClose = -1
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) lastClose = i
    }
  }
  if (lastClose === -1) return { content, changed: false }
  const trimmed = content.slice(0, lastClose + 1).trimEnd() + '\n'
  return { content: trimmed, changed: trimmed.length !== content.length }
}

/** Keep a single export default function App() for entry files. */
export function ensureSingleDefaultAppExport(
  path: string,
  content: string
): { content: string; changed: boolean } {
  if (!isAppEntryFile(path)) return { content, changed: false }

  let next = content
  if (/export\s+default\s+App\b\s*(?:;|$)/m.test(next)) {
    return { content: next, changed: false }
  }

  const exports = [...next.matchAll(/export\s+default\s+/g)]
  if (exports.length > 1) {
    const second = exports[1].index ?? next.length
    next = next.slice(0, second).trimEnd() + '\n'
    return { content: next, changed: true }
  }

  if (!/export\s+default\s+function\s+App\s*\(/.test(next)) {
    if (/function\s+App\s*\(/.test(next)) {
      next = next.replace(/function\s+App\s*\(/, 'export default function App(')
      return { content: next, changed: true }
    }
    const fn = next.match(/export\s+default\s+function\s+(\w+)\s*\(/)
    if (fn && fn[1] !== 'App') {
      next = next.replace(
        new RegExp(`export\\s+default\\s+function\\s+${fn[1]}\\s*\\(`),
        'export default function App('
      )
      return { content: next, changed: true }
    }
  }

  return { content: next, changed: false }
}

/** Run before any edit_file / full regen write of TSX source. */
export function preflightTsxForWrite(path: string, raw: string): TsxPreflightResult {
  const steps: string[] = []

  if (!isReactFile(path)) {
    const content = raw.trim() + '\n'
    return {
      content,
      steps: ['skip_non_react'],
      validation: validateFullRegenTsx(path, content),
    }
  }

  let content = raw
  const sanitized = sanitizeAndExtractTsx(content)
  content = sanitized.content
  steps.push(...sanitized.steps)

  if (isAppEntryFile(path)) {
    const wrapped = wrapJsxOnlyAsAppModule(content)
    if (wrapped.wrapped) {
      content = wrapped.content
      steps.push('wrapped_jsx_only_as_app_module')
    }
  }

  const apply = (name: string, fn: (s: string) => { content: string; changed: boolean }) => {
    const r = fn(content)
    if (r.changed) steps.push(name)
    content = r.content
  }

  apply('trim_stray_after_app', () => trimStrayAfterAppModule(content))
  apply('single_default_app', (s) => ensureSingleDefaultAppExport(path, s))
  apply('balance_parens', balanceParensHeuristic)

  const repaired = autoRepairTsx(path, content)
  content = repaired.content
  steps.push(...repaired.repairs)

  apply('trim_stray_final', () => trimStrayAfterAppModule(content))
  apply('single_default_app_final', (s) => ensureSingleDefaultAppExport(path, s))

  content = normalizeTsxLineEndings(content)
  const validation = validateFullRegenTsx(path, content)

  return { content, steps, validation }
}
