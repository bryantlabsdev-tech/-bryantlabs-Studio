export interface ParsedCssRuleBlock {
  selector: string
  body: string
  start: number
  end: number
}

function skipCssWhitespaceAndComments(text: string, index: number): number {
  let i = index
  while (i < text.length) {
    if (/\s/.test(text[i]!)) {
      i++
      continue
    }
    if (text[i] === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end >= 0 ? end + 2 : text.length
      continue
    }
    break
  }
  return i
}

function findMatchingCloseBrace(text: string, openBraceIndex: number): number {
  let depth = 0
  let inString = false
  let quote = ''
  let inComment = false

  for (let i = openBraceIndex; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]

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
      if (ch === quote && text[i - 1] !== '\\') inString = false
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
      if (depth === 0) return i
    }
  }

  return -1
}

/** Parse top-level CSS rule blocks (nested @media blocks stay intact). */
export function parseTopLevelCssRuleBlocks(css: string): ParsedCssRuleBlock[] {
  const blocks: ParsedCssRuleBlock[] = []
  let i = 0

  while (i < css.length) {
    i = skipCssWhitespaceAndComments(css, i)
    if (i >= css.length) break

    if (css[i] === '@') {
      const semi = css.indexOf(';', i)
      const nextBrace = css.indexOf('{', i)
      if (semi >= 0 && (nextBrace < 0 || semi < nextBrace)) {
        i = semi + 1
        continue
      }
    }

    const start = i
    const brace = css.indexOf('{', i)
    if (brace < 0) break

    const selector = css.slice(i, brace).trim()
    const close = findMatchingCloseBrace(css, brace)
    if (close < 0) break

    blocks.push({
      selector,
      body: css.slice(brace + 1, close),
      start,
      end: close + 1,
    })
    i = close + 1
  }

  return blocks
}

function normalizeCssMergeKey(selector: string): string | null {
  const s = selector.trim().replace(/\s+/g, ' ')
  if (/^:root$/i.test(s)) return ':root'
  if (/^body$/i.test(s)) return 'body'
  if (/^html$/i.test(s)) return 'html'
  if (/^html\s*,\s*body$/i.test(s) || /^body\s*,\s*html$/i.test(s)) return 'body,html'
  return null
}

function mergeCssRuleBodies(bodies: string[]): string {
  return bodies
    .map((b) => b.trim())
    .filter(Boolean)
    .join('\n')
}

/** Merge duplicate top-level :root / body / html blocks. */
export function mergeDuplicateCssRuleBlocks(content: string): { content: string; steps: string[] } {
  const blocks = parseTopLevelCssRuleBlocks(content)
  if (blocks.length < 2) return { content, steps: [] }

  const steps: string[] = []
  const remove = new Set<number>()
  const keepByKey = new Map<string, number>()

  for (let i = 0; i < blocks.length; i++) {
    const key = normalizeCssMergeKey(blocks[i]!.selector)
    if (!key) continue

    const existing = keepByKey.get(key)
    if (existing == null) {
      keepByKey.set(key, i)
      continue
    }

    const keep = blocks[existing]!
    keep.body = mergeCssRuleBodies([keep.body, blocks[i]!.body])
    remove.add(i)
    if (!steps.includes(`merge_duplicate_${key}`)) {
      steps.push(`merge_duplicate_${key}`)
    }
  }

  if (!remove.size) return { content, steps: [] }

  let out = ''
  let pos = 0
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!
    if (remove.has(i)) {
      pos = block.end
      continue
    }
    out += content.slice(pos, block.start)
    out += `${block.selector} {\n${block.body.trim()}\n}\n`
    pos = block.end
  }
  out += content.slice(pos)

  return { content: out.replace(/\n{3,}/g, '\n\n').trim() + '\n', steps }
}

export function countTopLevelRootBlocks(content: string): number {
  return parseTopLevelCssRuleBlocks(content).filter((b) =>
    /^:root$/i.test(b.selector.trim())
  ).length
}

export function countTopLevelBodyHtmlBlocks(content: string): number {
  return parseTopLevelCssRuleBlocks(content).filter((b) => {
    const s = b.selector.trim().replace(/\s+/g, ' ')
    return (
      /^body$/i.test(s) ||
      /^html$/i.test(s) ||
      /^body\s*,\s*html$/i.test(s) ||
      /^html\s*,\s*body$/i.test(s)
    )
  }).length
}
