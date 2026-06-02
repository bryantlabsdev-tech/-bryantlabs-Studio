import type { SanitizeExtractResult } from '@/lib/agent/full-regeneration/types'

const SMART_QUOTE_MAP: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2032': "'",
  '\u2033': '"',
}

const SHELL_PROMPT_RE = /^(?:\$|>|PS\s+[A-Z]:\\[^>]+>)\s*/gm
const FILENAME_LABEL_RE = /^(?:[\w./-]+\.(?:tsx|jsx|ts|js))\s*:\s*$/gm

function normalizeSmartQuotes(text: string): string {
  let out = text
  for (const [from, to] of Object.entries(SMART_QUOTE_MAP)) {
    out = out.split(from).join(to)
  }
  return out
}

function unescapeLiteralNewlines(text: string): string {
  if (!/\\n/.test(text) || /\n/.test(text)) return text
  if (/import\s+/.test(text) && /\\n/.test(text)) {
    return text.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"')
  }
  return text
}

export function stripMarkdownFences(text: string): string {
  let t = text.trim()
  const fence = t.match(/^```(?:tsx|jsx|typescript|ts|javascript|js|json|css)?\s*\n?([\s\S]*?)\n?```\s*$/i)
  if (fence) return fence[1].trim()
  return t.replace(/^```[\w]*\n?/i, '').replace(/\n?```$/i, '').trim()
}

export function removeLeadingProse(text: string): string {
  const lines = text.split('\n')
  let start = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) {
      start = i + 1
      continue
    }
    if (
      /^(?:here(?:'s| is)|sure|okay|ok[,!]?|i\s+will|let\s+me|the\s+(?:updated|complete)|below\s+is)/i.test(
        line
      )
    ) {
      start = i + 1
      continue
    }
    if (/^import\s+/.test(line) || /^export\s+/.test(line) || /^['"]use\s/.test(line)) {
      break
    }
    if (/^<\w+/.test(line) || /^function\s+/.test(line) || /^const\s+\w+\s*=/.test(line)) {
      break
    }
    if (line.length < 120 && !/[{}();]/.test(line)) {
      start = i + 1
      continue
    }
    break
  }
  return lines.slice(start).join('\n')
}

export function removeTrailingProse(text: string): string {
  const lines = text.split('\n')
  let end = lines.length
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (!line) {
      end = i
      continue
    }
    if (/^(?:import|export)\s+/.test(line)) {
      break
    }
    if (
      /^(?:hope\s+this|let\s+me\s+know|this\s+should|note:|explanation:)/i.test(line) ||
      (line.length < 100 && !/[{}();<>]/.test(line) && !/^\/\//.test(line))
    ) {
      end = i
      continue
    }
    break
  }
  return lines.slice(0, end).join('\n')
}

/** Pick the largest block that looks like a React/TSX module. */
export function extractLargestTsxBlock(text: string): string {
  const markers = [
    // Imports followed (possibly via interfaces/types/consts/comments) by export default.
    // Keeps top-level type/interface declarations that sit between imports and the component.
    /(?:^|\n)((?:import\s+[^\n]+\n(?:\s*\n)*)+[\s\S]*?export\s+default\s+[\s\S]*)$/i,
    // Every top-level import line before export default (allow blank lines between imports and export).
    /(?:^|\n)((?:import\s+[^\n]+\n(?:\s*\n)*)+export\s+default\s+[\s\S]*)$/i,
    /(?:^|\n)(export\s+default\s+function[\s\S]*)$/i,
    /(?:^|\n)(export\s+default\s+[\s\S]*)$/i,
    /(?:^|\n)(function\s+\w+\s*\([^)]*\)\s*\{[\s\S]*return\s*\([\s\S]*\)[\s\S]*\})/i,
  ]
  let best = ''
  for (const re of markers) {
    const m = text.match(re)
    const candidate = m?.[1]?.trim() ?? ''
    if (candidate.length > best.length) {
      best = candidate
    }
  }
  return best || text.trim()
}

export function removeFilenameLabels(text: string): string {
  return text.replace(FILENAME_LABEL_RE, '').trim()
}

export function removeMarkdownBackticksInline(text: string): string {
  return text.replace(/`([^`\n]+)`/g, (match, inner: string) => {
    // Preserve JS template literals — stripping their backticks breaks code
    // (e.g. `id-${x}` → id-${x} is a syntax error).
    if (inner.includes('${')) return match
    return inner
  })
}

export function removeAccidentalModuleDeclarations(text: string): string {
  return text
    .replace(/^\s*declare\s+module\s+['"][^'"]+['"]\s*\{[\s\S]*?\}\s*/gm, '')
    .replace(/^\s*declare\s+module\s+['"][^'"]+['"]\s*;?\s*/gm, '')
}

export function dedupeImportLines(text: string): string {
  const lines = text.split('\n')
  const seen = new Set<string>()
  const out: string[] = []
  let pastImports = false

  for (const line of lines) {
    const trimmed = line.trim()
    const isImport = /^import\s+/.test(trimmed)
    if (!isImport) {
      if (trimmed && pastImports === false && out.some((l) => /^import\s+/.test(l.trim()))) {
        pastImports = true
      }
      out.push(line)
      continue
    }
    const key = trimmed.replace(/\s+/g, ' ')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(line)
  }
  return out.join('\n')
}

export function trimIncompleteJsonWrapper(text: string): string {
  const t = text.trim()
  if (t.startsWith('{') && t.includes('"fullContent"')) {
    const start = t.indexOf('"fullContent"')
    const colon = t.indexOf(':', start)
    if (colon === -1) return text
    let i = colon + 1
    while (i < t.length && /\s/.test(t[i])) i++
    if (t[i] === '"') {
      let j = i + 1
      let escaped = false
      let buf = ''
      for (; j < t.length; j++) {
        const ch = t[j]
        if (escaped) {
          if (ch === 'n') buf += '\n'
          else if (ch === 't') buf += '\t'
          else if (ch === '"') buf += '"'
          else if (ch === '\\') buf += '\\'
          else buf += ch
          escaped = false
          continue
        }
        if (ch === '\\') {
          escaped = true
          continue
        }
        if (ch === '"') break
        buf += ch
      }
      if (buf.length > 40) return buf
    }
  }
  return text
}

export function sanitizeAndExtractTsx(raw: string): SanitizeExtractResult {
  const steps: string[] = []
  let content = raw

  content = stripMarkdownFences(content)
  if (content !== raw.trim()) steps.push('strip_markdown_fences')

  content = trimIncompleteJsonWrapper(content)
  content = removeFilenameLabels(content)
  content = content.replace(SHELL_PROMPT_RE, '')
  content = normalizeSmartQuotes(content)
  content = unescapeLiteralNewlines(content)
  content = removeMarkdownBackticksInline(content)
  content = removeLeadingProse(content)
  content = removeTrailingProse(content)
  content = extractLargestTsxBlock(content)
  content = removeAccidentalModuleDeclarations(content)
  content = dedupeImportLines(content)

  if (steps.length === 0 && content !== raw) steps.push('normalize')
  else if (steps.length === 0) steps.push('extract')

  return { content: content.trim(), steps }
}

export function normalizeTsxLineEndings(content: string): string {
  let next = content.replace(/\r\n/g, '\n')
  if (!next.endsWith('\n')) next += '\n'
  return next
}
