import type { FullRegenValidationResult } from '@/lib/agent/full-regeneration/types'
import {
  countTopLevelBodyHtmlBlocks,
  countTopLevelRootBlocks,
} from '@/lib/agent/full-regeneration/css-rule-blocks'

export interface CssValidationIssue {
  line?: number
  column?: number
  message: string
  code: string
  token?: string
  snippet?: string
}

function lineNumberAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length
}

function columnAt(text: string, index: number): number {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1
  return index - lineStart + 1
}

function snippetAroundLine(content: string, lineNum: number, radius = 1): string {
  const lines = content.split('\n')
  const idx = Math.max(0, lineNum - 1)
  const start = Math.max(0, idx - radius)
  const end = Math.min(lines.length, idx + radius + 1)
  return lines
    .slice(start, end)
    .map((l, i) => `${start + i + 1}: ${l}`)
    .join('\n')
}

function extractJsonLeakToken(line: string): string | undefined {
  const m = line.trim().match(/^\\?"([^"\\]+)\\?"\s*:/)
  return m?.[1]
}

/** Detect JSON/TS leak lines like `"failure": true,` inside CSS. */
export function detectJsonLeakInCss(content: string): CssValidationIssue[] {
  const issues: CssValidationIssue[] = []
  const lines = content.split('\n')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue

    const jsonProp =
      /^\\?"[a-zA-Z_][\w-]*\\?"\s*:\s*(?:true|false|null|-?\d+(?:\.\d+)?|"[^"]*")\s*,?\s*$/.test(
        trimmed
      )
    const quotedOnly = /^\\?"[a-zA-Z_][\w-]*\\?"\s*,?\s*$/.test(trimmed)

    if (jsonProp || quotedOnly) {
      const token = extractJsonLeakToken(line) ?? trimmed.slice(0, 24)
      issues.push({
        code: 'json_in_css',
        message: `Invalid CSS: JSON-like token ${token}`,
        line: i + 1,
        column: line.indexOf('"') >= 0 ? line.indexOf('"') + 1 : 1,
        token,
        snippet: snippetAroundLine(content, i + 1),
      })
    }
  }

  const inlineJson =
    /\\?"[a-zA-Z_][\w-]*\\?"\s*:\s*(?:true|false|null|-?\d+(?:\.\d+)?)/g
  let match: RegExpExecArray | null
  while ((match = inlineJson.exec(content)) !== null) {
    const line = lineNumberAt(content, match.index)
    issues.push({
      code: 'json_in_css',
      message: `Invalid CSS: JSON-like token ${match[0].trim()}`,
      line,
      column: columnAt(content, match.index),
      token: match[0].slice(0, 24),
      snippet: snippetAroundLine(content, line),
    })
    break
  }

  return issues
}

export function cssErrorSignature(issues: CssValidationIssue[]): string {
  return issues
    .map((i) => `${i.code}:${i.line ?? 0}:${i.token ?? ''}`)
    .sort()
    .join('|')
}

export interface CssValidationDetailedResult {
  ok: boolean
  issues: CssValidationIssue[]
  official: FullRegenValidationResult['official']
}

/** Lightweight CSS validity checks before apply. */
export function validateCssContentDetailed(content: string): CssValidationDetailedResult {
  const issues: CssValidationIssue[] = [...detectJsonLeakInCss(content)]
  const trimmed = content.trim()

  if (!trimmed) {
    issues.push({ code: 'empty', message: 'CSS content is empty', line: 1, column: 1 })
  }

  let depth = 0
  let inString = false
  let quote = ''
  let inComment = false

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    const next = content[i + 1]

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false
        i++
      }
      continue
    }

    if (!inString && ch === '/' && next === '*') {
      inComment = true
      i++
      continue
    }

    if (inString) {
      if (ch === quote && content[i - 1] !== '\\') inString = false
      continue
    }

    if (ch === '"' || ch === "'") {
      inString = true
      quote = ch
      continue
    }

    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth < 0) {
        const line = lineNumberAt(content, i)
        issues.push({
          code: 'unmatched_brace',
          message: 'Unmatched closing brace',
          line,
          column: columnAt(content, i),
          token: '}',
          snippet: snippetAroundLine(content, line),
        })
        depth = 0
      }
    }
  }

  if (depth !== 0) {
    issues.push({
      code: 'unmatched_brace',
      message: `Unmatched braces (${depth > 0 ? 'missing closing' : 'extra closing'})`,
      line: content.split('\n').length,
      column: 1,
    })
  }

  const rootBlockCount = countTopLevelRootBlocks(content)
  if (rootBlockCount > 1) {
    issues.push({
      code: 'duplicate_root',
      message: `Duplicate :root blocks (${rootBlockCount})`,
      line: 1,
      column: 1,
    })
  }

  const bodyHtmlBlockCount = countTopLevelBodyHtmlBlocks(content)
  if (bodyHtmlBlockCount > 2) {
    issues.push({
      code: 'duplicate_root',
      message: 'Multiple body/html blocks — merge into one base section',
    })
  }

  if (/@media[^{]*\{[^{}]*\{[^{}]*\{/.test(content)) {
    issues.push({
      code: 'deep_nesting',
      message: 'Suspiciously deep @media nesting',
    })
  }

  const mediaOpens = (content.match(/@media\b/gi) ?? []).length
  const mediaWithBraces = (content.match(/@media[^{]+\{/gi) ?? []).length
  if (mediaOpens > mediaWithBraces) {
    issues.push({
      code: 'malformed_media',
      message: 'Malformed @media query (missing opening brace)',
    })
  }

  if (/@media[^{]*$/m.test(content)) {
    issues.push({
      code: 'malformed_media',
      message: 'Incomplete @media block at end of file',
    })
  }

  const ok = issues.length === 0
  return {
    ok,
    issues,
    official: {
      ok,
      parser: 'typescript',
      diagnostics: issues.map((d) => ({
        message: d.message,
        line: d.line ?? 1,
        column: d.column ?? 1,
      })),
      summary: ok ? 'CSS validation passed' : issues.map((i) => i.message).join('; '),
    },
  }
}

/** @deprecated Use validateCssContentDetailed */
export function validateCssContent(content: string): FullRegenValidationResult {
  const detailed = validateCssContentDetailed(content)
  return {
    ok: detailed.ok,
    official: detailed.official,
  }
}

export function formatCssValidation(result: FullRegenValidationResult): string {
  if (result.ok) return 'CSS validation: passed'
  return result.official.diagnostics.map((d) => d.message).join('; ')
}

export function formatCssValidationIssuesForModel(issues: CssValidationIssue[]): string {
  if (!issues.length) return 'CSS validation passed'
  return issues
    .slice(0, 6)
    .map((i) => {
      const loc =
        i.line != null
          ? `line ${i.line}${i.column != null ? `:${i.column}` : ''}`
          : 'stylesheet'
      const token = i.token ? ` token="${i.token}"` : ''
      const snip = i.snippet ? `\n${i.snippet}` : ''
      return `- ${loc}${token}: ${i.message}${snip}`
    })
    .join('\n')
}
