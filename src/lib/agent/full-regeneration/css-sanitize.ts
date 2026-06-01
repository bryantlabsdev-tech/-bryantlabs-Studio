import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'

const SMART_QUOTE_MAP: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
}

function normalizeSmartQuotes(text: string): string {
  let out = text
  for (const [from, to] of Object.entries(SMART_QUOTE_MAP)) {
    out = out.split(from).join(to)
  }
  return out
}

/** Remove standalone ``` / ```css lines (including double-open fences from cloud models). */
export function stripCssFenceLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^```(?:css|scss)?\s*$/i.test(line.trim()))
    .join('\n')
    .trim()
}

export function extractLargestCssBlock(text: string): string {
  const t = text.trim()
  if (!t.includes('{')) return t

  const blocks: string[] = []
  let depth = 0
  let blockStart = -1
  let inString = false
  let quote = ''

  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (inString) {
      if (ch === quote && t[i - 1] !== '\\') inString = false
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = true
      quote = ch
      continue
    }
    if (ch === '{') {
      if (depth === 0) {
        let start = i
        while (start > 0 && /[\w.#\[:>+~*%-]/.test(t[start - 1]!)) start--
        const lineStart = t.lastIndexOf('\n', start - 1)
        if (lineStart >= 0) start = lineStart + 1
        const prelude = t.slice(start, i).trim()
        if (prelude.startsWith('@')) {
          const at = t.lastIndexOf('@', i)
          if (at >= 0) start = at
        }
        blockStart = start
      }
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0 && blockStart >= 0) {
        blocks.push(t.slice(blockStart, i + 1).trim())
        blockStart = -1
      }
    }
  }

  if (blocks.length === 0) {
    const open = t.indexOf('{')
    const close = t.lastIndexOf('}')
    if (open >= 0 && close > open) {
      const lineStart = t.lastIndexOf('\n', open)
      return t.slice(lineStart >= 0 ? lineStart + 1 : 0, close + 1).trim()
    }
    return t
  }

  return blocks.sort((a, b) => b.length - a.length)[0] ?? t
}

export function sanitizeAndExtractCss(raw: string): { content: string; steps: string[] } {
  const steps: string[] = []
  let content = raw.trim()
  if (!content) return { content: '', steps: ['empty'] }

  content = stripMarkdownFences(content)
  if (content !== raw.trim()) steps.push('strip_markdown_fences')

  const afterFences = stripCssFenceLines(content)
  if (afterFences !== content) {
    steps.push('strip_css_fence_lines')
    content = afterFences
  }

  content = normalizeSmartQuotes(content)
  content = content.replace(/^[^{@/\s*].*$/gm, (line) => {
    const t = line.trim()
    if (!t) return line
    if (/^(@|\/\*|\*|\.|#|:root|body|html|\[)/.test(t)) return line
    if (t.includes('{') || t.includes('}')) return line
    return ''
  })

  const looksFull =
    (content.match(/\}\s*\n/g) ?? []).length >= 2 ||
    /:root\s*\{/.test(content) ||
    /@media\b/.test(content)

  if (!looksFull) {
    const extracted = extractLargestCssBlock(content)
    if (extracted.length > 20 && extracted.includes('{')) {
      content = extracted
      steps.push('extract_css_block')
    }
  }

  content = content.replace(/\n{3,}/g, '\n\n').trim()
  if (content && !content.endsWith('\n')) content += '\n'
  return { content, steps }
}
