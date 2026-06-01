import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import type { StructuredDiagnostic } from '@/types/agent-run'

export type AppExportPattern = 'default_function' | 'declare_then_default' | 'const_then_default'

export interface AppDeclarationScan {
  constApp: number
  functionApp: number
  exportDefaultFunctionApp: number
  exportDefaultApp: number
  totalAppBindings: number
}

export interface AppDeclarationValidation {
  ok: boolean
  errors: string[]
  pattern?: AppExportPattern
}

export interface NormalizeAppDeclarationsResult {
  content: string
  normalized: boolean
  steps: string[]
}

const RE_EXPORT_DEFAULT_FUNCTION_APP = /export\s+default\s+function\s+App\s*\(/g
const RE_EXPORT_DEFAULT_APP = /export\s+default\s+App\b\s*(?:;|$)/gm
const RE_CONST_APP = /(?:^|[;{}])\s*(?:const|let|var)\s+App\s*[=:]/gm
const RE_FUNCTION_APP = /(?<!export\s+default\s+)function\s+App\s*\(/g

function countMatches(re: RegExp, source: string): number {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`
  const r = new RegExp(re.source, flags)
  return [...source.matchAll(r)].length
}

/** Scan App.tsx for component declaration shapes. */
export function scanAppDeclarations(content: string): AppDeclarationScan {
  const constApp = countMatches(RE_CONST_APP, content)
  const functionApp = countMatches(RE_FUNCTION_APP, content)
  const exportDefaultFunctionApp = countMatches(RE_EXPORT_DEFAULT_FUNCTION_APP, content)
  const exportDefaultApp = countMatches(RE_EXPORT_DEFAULT_APP, content)
  return {
    constApp,
    functionApp,
    exportDefaultFunctionApp,
    exportDefaultApp,
    totalAppBindings:
      constApp + functionApp + exportDefaultFunctionApp + (exportDefaultApp > 0 ? 1 : 0),
  }
}

function findMatchingBrace(source: string, openIndex: number): number {
  if (source[openIndex] !== '{') return -1
  let depth = 0
  let inString: '"' | "'" | '`' | null = null
  let escape = false
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i]
    if (inString) {
      if (escape) {
        escape = false
        continue
      }
      if (ch === '\\') {
        escape = true
        continue
      }
      if (ch === inString) inString = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inString = ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** Remove `export default function App(...) { ... }` blocks (keeps const/function App). */
export function removeExportDefaultFunctionAppBlocks(source: string): {
  content: string
  removed: number
} {
  let content = source
  let removed = 0
  const re = /export\s+default\s+function\s+App\s*\([^)]*\)\s*(?::\s*[^{]+)?\s*\{/g

  for (;;) {
    const m = re.exec(content)
    if (!m) break
    const braceStart = content.indexOf('{', m.index + m[0].length - 1)
    const braceEnd = findMatchingBrace(content, braceStart)
    if (braceEnd < 0) break
    let end = braceEnd + 1
    while (end < content.length && /\s/.test(content[end]!)) end++
    if (content[end] === ';') end++
    content = content.slice(0, m.index) + content.slice(end)
    removed++
    re.lastIndex = 0
  }

  return { content: content.replace(/\n{3,}/g, '\n\n').trim() + '\n', removed }
}

function ensureExportDefaultApp(content: string): string {
  if (RE_EXPORT_DEFAULT_APP.test(content)) {
    RE_EXPORT_DEFAULT_APP.lastIndex = 0
    return content
  }
  const hasAppBinding = RE_CONST_APP.test(content) || RE_FUNCTION_APP.test(content)
  RE_CONST_APP.lastIndex = 0
  RE_FUNCTION_APP.lastIndex = 0
  if (!hasAppBinding) return content
  const trimmed = content.trimEnd()
  return `${trimmed}\n\nexport default App\n`
}

/**
 * Fix const/function App + duplicate `export default function App` (TS2652).
 * Prefers const/function + `export default App`.
 */
export function normalizeConflictingAppDeclarations(
  content: string
): NormalizeAppDeclarationsResult {
  const steps: string[] = []
  let normalized = content
  const before = scanAppDeclarations(normalized)

  if (
    before.exportDefaultFunctionApp > 0 &&
    (before.constApp > 0 || before.functionApp > 0)
  ) {
    const removed = removeExportDefaultFunctionAppBlocks(normalized)
    normalized = removed.content
    if (removed.removed > 0) {
      steps.push(`removed_export_default_function_app_blocks=${removed.removed}`)
    }
    normalized = ensureExportDefaultApp(normalized)
    steps.push('ensure_export_default_app')
    return { content: normalized, normalized: true, steps }
  }

  if (before.exportDefaultFunctionApp > 1) {
    const removed = removeExportDefaultFunctionAppBlocks(normalized)
    normalized = removed.content
    if (removed.removed > 0) {
      steps.push(`removed_duplicate_export_default_function_app=${removed.removed}`)
      return { content: normalized, normalized: true, steps }
    }
  }

  return { content, normalized: false, steps }
}

/** Validate App.tsx has a single legal export pattern (after normalization). */
export function validateAppDeclarations(content: string): AppDeclarationValidation {
  const scan = scanAppDeclarations(content)
  const errors: string[] = []

  if (scan.exportDefaultFunctionApp > 1) {
    errors.push('Multiple export default function App() declarations — keep exactly one App export.')
  }
  if (scan.constApp > 1) {
    errors.push('Multiple const/let/var App bindings — use a single App component.')
  }
  if (scan.functionApp > 1) {
    errors.push('Multiple function App() declarations — use a single App component.')
  }
  if (scan.exportDefaultApp > 1) {
    errors.push('Multiple export default App statements — keep one default export.')
  }

  const hasConst = scan.constApp > 0
  const hasFn = scan.functionApp > 0
  const hasEdf = scan.exportDefaultFunctionApp > 0
  const hasEda = scan.exportDefaultApp > 0

  if (hasConst && hasEdf) {
    errors.push(
      'Invalid mix: const App with export default function App() causes TS2652 — use export default App only.'
    )
  }
  if (hasFn && hasEdf) {
    errors.push(
      'Invalid mix: function App with export default function App() — use function App plus export default App, or export default function App() alone.'
    )
  }
  if (hasConst && hasFn) {
    errors.push('Invalid mix: const App and function App() in the same module.')
  }
  if (hasEdf && hasEda) {
    errors.push('Invalid mix: export default function App and export default App in the same module.')
  }

  if (!hasEdf && !hasEda) {
    errors.push('Missing export default — use export default function App() or export default App.')
  }

  if (errors.length) {
    return { ok: false, errors }
  }

  if (hasEdf && !hasConst && !hasFn && !hasEda) {
    return { ok: true, errors: [], pattern: 'default_function' }
  }
  if (hasFn && hasEda && !hasConst && !hasEdf) {
    return { ok: true, errors: [], pattern: 'declare_then_default' }
  }
  if (hasConst && hasEda && !hasFn && !hasEdf) {
    return { ok: true, errors: [], pattern: 'const_then_default' }
  }

  errors.push('Unrecognized App export pattern — use one of: export default function App(), or App + export default App.')
  return { ok: false, errors }
}

/** Run normalization then validation for App.tsx apply pipeline. */
export function prepareAppEntryDeclarations(rawContent: string): {
  content: string
  errors: string[]
  steps: string[]
} {
  const steps: string[] = []
  let content = rawContent
  const norm = normalizeConflictingAppDeclarations(content)
  content = norm.content
  if (norm.normalized) steps.push(...norm.steps)

  const validation = validateAppDeclarations(content)
  if (!validation.ok) {
    return { content, errors: validation.errors, steps }
  }
  steps.push(`app_export_pattern=${validation.pattern ?? 'unknown'}`)
  return { content, errors: [], steps }
}

export function isAppTs2652Diagnostic(d: StructuredDiagnostic): boolean {
  if (d.severity !== 'error') return false
  const code = d.tsCode?.toUpperCase()
  const mergedApp =
    code === 'TS2652' ||
    /Merged declaration\s+['`]App['`]/i.test(d.message) ||
    /cannot include a default export declaration/i.test(d.message)
  if (!mergedApp) return false
  if (!d.file) return true
  return isMainAppEntryPath(d.file)
}

/** Deterministic repair for TS2652 duplicate App exports. */
export function repairAppTs2652Content(content: string): {
  content: string
  repaired: boolean
  errors: string[]
  steps: string[]
} {
  const prep = prepareAppEntryDeclarations(content)
  if (prep.errors.length === 0) {
    return {
      content: prep.content,
      repaired: prep.content !== content,
      errors: [],
      steps: prep.steps,
    }
  }
  const norm = normalizeConflictingAppDeclarations(content)
  const validation = validateAppDeclarations(norm.content)
  return {
    content: norm.content,
    repaired: norm.normalized,
    errors: validation.errors,
    steps: [...norm.steps],
  }
}
