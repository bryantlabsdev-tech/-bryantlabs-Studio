import type { RepairPassResult } from '@/lib/agent/full-regeneration/types'
import { dedupeImportLines, normalizeTsxLineEndings } from '@/lib/agent/full-regeneration/sanitize'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'

function ensureReactImportIfHooks(content: string): { content: string; changed: boolean } {
  const usesHooks = /\buseState\b|\buseEffect\b|\buseMemo\b|\buseCallback\b|\buseRef\b/.test(
    content
  )
  const hasReactImport = /import\s+React\b/.test(content) || /import\s+\{[^}]*\}\s+from\s+['"]react['"]/.test(content)
  if (!usesHooks || hasReactImport) return { content, changed: false }

  const names: string[] = []
  if (/\buseState\b/.test(content)) names.push('useState')
  if (/\buseEffect\b/.test(content)) names.push('useEffect')
  if (/\buseMemo\b/.test(content)) names.push('useMemo')
  if (/\buseCallback\b/.test(content)) names.push('useCallback')
  if (/\buseRef\b/.test(content)) names.push('useRef')
  const importLine = `import { ${names.join(', ')} } from 'react'\n`

  if (/^import\s+/.test(content)) {
    return { content: `${importLine}${content}`, changed: true }
  }
  return { content: `${importLine}\n${content}`, changed: true }
}

function ensureDefaultExport(content: string): { content: string; changed: boolean } {
  if (/export\s+default\s+App\b\s*(?:;|$)/m.test(content)) {
    return { content, changed: false }
  }
  if (/export\s+default\s+/.test(content)) return { content, changed: false }
  const fn = content.match(/function\s+([A-Z]\w*)\s*\(/)
  if (fn) {
    return {
      content: content.replace(
        new RegExp(`function\\s+${fn[1]}\\s*\\(`),
        `export default function ${fn[1]}(`
      ),
      changed: true,
    }
  }
  if (/function\s+App\s*\(/.test(content)) {
    return { content: content.replace(/function\s+App\s*\(/, 'export default function App('), changed: true }
  }
  return {
    content: `${content.trim()}\n\nexport default function App() {\n  return <div>App</div>\n}\n`,
    changed: true,
  }
}

function balanceBracesHeuristic(content: string): { content: string; changed: boolean } {
  let open = 0
  let close = 0
  for (const ch of content) {
    if (ch === '{') open++
    if (ch === '}') close++
  }
  if (open > close && open - close <= 3) {
    return { content: content + '}'.repeat(open - close) + '\n', changed: true }
  }
  return { content, changed: false }
}

/** Wrap multiple direct JSX children of `return (` (same indent) in a fragment. */
function ensureSingleJsxRoot(content: string): { content: string; changed: boolean } {
  const lines = content.split('\n')
  const returnIdx = lines.findIndex((l) => /return\s*\(\s*$/.test(l.trim()))
  if (returnIdx === -1) return { content, changed: false }

  let minIndent: number | null = null
  const rootLines: number[] = []

  for (let i = returnIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()
    if (!t) continue
    if (t === ')' || t.startsWith(')')) break

    const indent = line.match(/^(\s*)/)?.[1]?.length ?? 0
    if (/^<[A-Za-z][\w-]*[\s/>]/.test(t) && !t.startsWith('</')) {
      if (minIndent == null || indent < minIndent) {
        minIndent = indent
        rootLines.length = 0
        rootLines.push(i)
      } else if (indent === minIndent) {
        rootLines.push(i)
      }
    }
  }

  if (rootLines.length < 2) return { content, changed: false }

  const first = rootLines[0]
  const last = rootLines[rootLines.length - 1]
  const indent = lines[first].match(/^(\s*)/)?.[1] ?? '    '
  const wrapped = [
    ...lines.slice(0, first),
    `${indent}<>`,
    ...lines.slice(first, last + 1),
    `${indent}</>`,
    ...lines.slice(last + 1),
  ].join('\n')
  return { content: wrapped, changed: true }
}

function fixCommonMalformedQuotes(content: string): { content: string; changed: boolean } {
  let next = content
  const before = next
  next = next.replace(/from\s+([^\s'";]+)\s*;/g, "from '$1';")
  next = next.replace(
    /^(\s*import\s+[\s\S]*?\sfrom\s+)([A-Za-z@][\w./-]*)\s*$/gm,
    (_, head, mod) => `${head}'${mod.replace(/['"]/g, '')}'`
  )
  return { content: next, changed: next !== before }
}

function removeStrayBackticks(content: string): { content: string; changed: boolean } {
  const next = content.replace(/^`+|`+$/gm, '')
  return { content: next, changed: next !== content }
}

function stripProseLinesInside(content: string): { content: string; changed: boolean } {
  const lines = content.split('\n')
  const filtered = lines.filter((line) => {
    const t = line.trim()
    if (!t) return true
    if (/^(?:Note:|Explanation:|Here is)/i.test(t) && !/[{}();<>]/.test(t)) return false
    return true
  })
  const next = filtered.join('\n')
  return { content: next, changed: next !== content }
}

/** Generic TSX repairs — no app-specific logic. */
export function autoRepairTsx(path: string, content: string): RepairPassResult {
  const repairs: string[] = []
  let next = content

  if (!isReactFile(path)) {
    return { content: normalizeTsxLineEndings(next), repairs }
  }

  const apply = (name: string, fn: (s: string) => { content: string; changed: boolean }) => {
    const r = fn(next)
    if (r.changed) repairs.push(name)
    next = r.content
  }

  apply('remove_stray_backticks', removeStrayBackticks)
  apply('strip_prose_lines', stripProseLinesInside)
  apply('fix_quotes', fixCommonMalformedQuotes)
  apply('dedupe_imports', (s) => {
    const d = dedupeImportLines(s)
    return { content: d, changed: d !== s }
  })
  apply('react_import', ensureReactImportIfHooks)
  apply('default_export', ensureDefaultExport)
  apply('balance_braces', balanceBracesHeuristic)
  apply('jsx_single_root', ensureSingleJsxRoot)

  return { content: normalizeTsxLineEndings(next), repairs }
}
