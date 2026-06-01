/** Normalize line endings for matching. */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Remove trailing semicolons on each line (JSX return lines often omit them). */
function stripTrailingSemicolons(text: string): string {
  return normalizeLineEndings(text)
    .split('\n')
    .map((line) => line.replace(/;(\s*)$/, '$1'))
    .join('\n')
}

/**
 * Build regex that matches `find` with flexible whitespace between tokens.
 */
function flexibleWhitespacePattern(find: string): RegExp | null {
  const norm = normalizeLineEndings(find).trim()
  if (!norm || norm.length > 800) return null
  const parts = norm.split(/\s+/).map(escapeRegex).filter(Boolean)
  if (parts.length === 0) return null
  try {
    return new RegExp(parts.join('\\s+'), 'm')
  } catch {
    return null
  }
}

/**
 * Match a multi-line find block allowing different base indentation in source.
 */
function tryIndentInsensitiveBlock(
  source: string,
  find: string,
  replace: string
): { ok: true; content: string; matchedFind: string } | { ok: false } {
  const srcLines = normalizeLineEndings(source).split('\n')
  const findLines = normalizeLineEndings(find)
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l, i, arr) => l.length > 0 || i < arr.length - 1)
  if (findLines.length === 0 || findLines.length > 40) return { ok: false }

  const trimmedFind = findLines.map((l) => l.trim())
  const minLen = trimmedFind.length

  for (let start = 0; start <= srcLines.length - minLen; start++) {
    let ok = true
    for (let j = 0; j < minLen; j++) {
      if (srcLines[start + j]!.trim() !== trimmedFind[j]) {
        ok = false
        break
      }
    }
    if (!ok) continue

    const matchedLines = srcLines.slice(start, start + minLen)
    const matchedFind = matchedLines.join('\n')
    const replaceLines = normalizeLineEndings(replace).split('\n')
    const indent = matchedLines[0]!.match(/^(\s*)/)?.[1] ?? ''
    const indentedReplace = replaceLines
      .map((line, idx) => {
        if (!line.trim()) return line
        if (idx === 0 && line.trimStart() === line) return indent + line
        const base = replaceLines[0]!.match(/^(\s*)/)?.[1] ?? ''
        const extra = line.startsWith(base) ? line.slice(base.length) : line.trimStart()
        return indent + extra
      })
      .join('\n')

    const before = srcLines.slice(0, start).join('\n')
    const after = srcLines.slice(start + minLen).join('\n')
    const content = [before, indentedReplace, after].filter((p, i) => p.length > 0 || i === 0).join('\n')
    return { ok: true, content, matchedFind }
  }

  return { ok: false }
}

export type FindReplaceAttempt =
  | 'exact'
  | 'trimmed'
  | 'no_trailing_semicolon'
  | 'flexible_whitespace'
  | 'indent_insensitive'
  | 'smaller_snippet'

export interface TolerantFindReplaceResult {
  ok: boolean
  content: string
  matchedFind?: string
  attempt?: FindReplaceAttempt
  error?: string
}

/**
 * Try find/replace with progressively more tolerant matching.
 */
export function applyTolerantFindReplace(
  source: string,
  find: string,
  replace: string,
  opts?: { allowSmallerSnippet?: boolean }
): TolerantFindReplaceResult {
  const src = normalizeLineEndings(source)
  const f0 = normalizeLineEndings(find)
  const rep = normalizeLineEndings(replace)

  if (!f0.trim()) {
    return { ok: false, content: source, error: 'empty find string' }
  }

  const attempts: Array<() => TolerantFindReplaceResult | null> = [
    () => {
      if (!src.includes(f0)) return null
      return {
        ok: true,
        content: src.replace(f0, rep),
        matchedFind: f0,
        attempt: 'exact',
      }
    },
    () => {
      const f = f0.trim()
      if (f === f0 || !src.includes(f)) return null
      return {
        ok: true,
        content: src.replace(f, rep),
        matchedFind: f,
        attempt: 'trimmed',
      }
    },
    () => {
      const f = stripTrailingSemicolons(f0)
      if (f === f0 || !f.trim() || !src.includes(f)) return null
      return {
        ok: true,
        content: src.replace(f, rep),
        matchedFind: f,
        attempt: 'no_trailing_semicolon',
      }
    },
    () => {
      const re = flexibleWhitespacePattern(f0)
      if (!re) return null
      const m = src.match(re)
      if (!m || m.index == null) return null
      return {
        ok: true,
        content: src.slice(0, m.index) + rep + src.slice(m.index + m[0].length),
        matchedFind: m[0],
        attempt: 'flexible_whitespace',
      }
    },
    () => {
      const block = tryIndentInsensitiveBlock(src, f0, rep)
      if (!block.ok) return null
      return {
        ok: true,
        content: block.content,
        matchedFind: block.matchedFind,
        attempt: 'indent_insensitive',
      }
    },
  ]

  if (opts?.allowSmallerSnippet !== false) {
    attempts.push(() => {
      const lines = f0
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      for (let n = lines.length; n >= 1; n--) {
        for (let start = 0; start <= lines.length - n; start++) {
          const snippet = lines.slice(start, start + n).join('\n')
          if (snippet.length < 8) continue
          if (!src.includes(snippet)) {
            const flex = flexibleWhitespacePattern(snippet)
            if (flex) {
              const m = src.match(flex)
              if (m && m.index != null) {
                return {
                  ok: true,
                  content: src.slice(0, m.index) + rep + src.slice(m.index + m[0].length),
                  matchedFind: m[0],
                  attempt: 'smaller_snippet',
                }
              }
            }
            continue
          }
          return {
            ok: true,
            content: src.replace(snippet, rep),
            matchedFind: snippet,
            attempt: 'smaller_snippet',
          }
        }
      }
      return null
    })
  }

  for (const attempt of attempts) {
    const result = attempt()
    if (result?.ok) return result
  }

  return { ok: false, content: source, error: 'find string not found (tolerant match exhausted)' }
}
