import { analyzeReactFile, isReactFile } from '@/lib/agent/jsx-edit-strategy'

export type FileSliceStrategy =
  | 'full'
  | 'css-rules'
  | 'jsx-region'
  | 'escalated-full'

export interface FileSliceDiagnostics {
  path: string
  originalChars: number
  slicedChars: number
  reductionPercent: number
  strategy: FileSliceStrategy
  lineRanges?: string
}

export interface SliceFileOptions {
  path: string
  content: string
  task: string
  forceFull?: boolean
}

export interface SliceFileResult {
  content: string
  diagnostics: FileSliceDiagnostics
  usedFullFile: boolean
}

const BROAD_EDIT_RE =
  /\b(dashboard|rebuild|from scratch|refactor (all|entire)|migrate|rewrite (the )?whole|full file|entire file)\b/i

const MIN_LINES_TO_SLICE = 20
const MIN_CHARS_TO_SLICE = 600
const FULL_FILE_CHAR_RATIO = 0.82

const SLICE_START = '--- RELEVANT SECTION START ---'
const SLICE_END = '--- RELEVANT SECTION END ---'

export function formatSliceDiagnosticsLine(d: FileSliceDiagnostics): string {
  if (d.strategy === 'full' || d.reductionPercent < 5) {
    return `File slice: ${d.path} (full file, ${d.originalChars} chars)`
  }
  return `File slice: ${d.path} — ${d.originalChars} → ${d.slicedChars} chars (${d.reductionPercent}% smaller, ${d.strategy}${d.lineRanges ? `, lines ${d.lineRanges}` : ''})`
}

function fileHeader(path: string): string {
  return `--- FILE: ${path} ---`
}

function reductionPercent(original: number, sliced: number): number {
  if (original <= 0) return 0
  return Math.max(0, Math.round((1 - sliced / original) * 100))
}

function shouldEscalateToFullFile(
  path: string,
  content: string,
  task: string,
  forceFull?: boolean
): boolean {
  if (forceFull) return true
  if (BROAD_EDIT_RE.test(task)) return true
  const lines = content.split('\n').length
  if (lines < MIN_LINES_TO_SLICE && content.length < MIN_CHARS_TO_SLICE) return true
  if (/\b(rewrite|refactor)\s+(this\s+)?(whole\s+)?(file|component)\b/i.test(task)) {
    return true
  }
  if (/\.(json|md|html)$/i.test(path) && lines < 120) return true
  const exportCount = (content.match(/^export\s+/gm) ?? []).length
  if (exportCount > 2 && /\.(tsx?|jsx?)$/i.test(path)) return true
  return false
}

export function extractTaskKeywords(task: string): {
  classes: string[]
  ids: string[]
  properties: string[]
  identifiers: string[]
} {
  const classes = new Set<string>()
  const ids = new Set<string>()
  const properties = new Set<string>()
  const identifiers = new Set<string>()

  let m: RegExpExecArray | null
  const classRe = /\.([a-zA-Z][\w-]*)/g
  while ((m = classRe.exec(task)) !== null) classes.add(m[1])

  const idRe = /#([a-zA-Z][\w-]*)/g
  while ((m = idRe.exec(task)) !== null) ids.add(m[1])

  const propRe =
    /\b(color|background|font|padding|margin|border|width|height|display|flex|grid|opacity|radius|shadow)\b/gi
  while ((m = propRe.exec(task)) !== null) properties.add(m[1].toLowerCase())

  const wordRe = /\b([a-z][a-zA-Z0-9]{2,}|[A-Z][a-zA-Z0-9]+)\b/g
  const stop = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'only',
    'edit',
    'change',
    'update',
    'file',
    'component',
    'app',
    'tsx',
    'jsx',
    'css',
  ])
  while ((m = wordRe.exec(task)) !== null) {
    const w = m[1]
    if (!stop.has(w.toLowerCase())) identifiers.add(w)
  }

  return {
    classes: [...classes],
    ids: [...ids],
    properties: [...properties],
    identifiers: [...identifiers],
  }
}

interface CssRuleBlock {
  selector: string
  start: number
  end: number
  startLine: number
  endLine: number
}

function parseCssRuleBlocks(content: string): CssRuleBlock[] {
  const lines = content.split('\n')
  const blocks: CssRuleBlock[] = []
  let i = 0

  while (i < lines.length) {
    if (!lines[i].includes('{')) {
      i++
      continue
    }

    let selStart = i
    while (selStart > 0) {
      const prev = lines[selStart - 1].trim()
      if (!prev || prev.endsWith('}') || prev.includes('{')) break
      selStart--
    }

    let depth = 0
    let endLine = i
    for (let j = i; j < lines.length; j++) {
      for (const ch of lines[j]) {
        if (ch === '{') depth++
        else if (ch === '}') depth--
      }
      endLine = j
      if (depth <= 0) break
    }

    const selector = lines
      .slice(selStart, i + 1)
      .join('\n')
      .replace(/\{[\s\S]*$/, '')
      .trim()

    blocks.push({
      selector,
      start: 0,
      end: 0,
      startLine: selStart + 1,
      endLine: endLine + 1,
    })

    i = endLine + 1
  }

  return blocks
}

function sliceCssFile(
  _path: string,
  content: string,
  task: string
): { ranges: Array<[number, number]>; strategy: FileSliceStrategy } | null {
  const keywords = extractTaskKeywords(task)
  const blocks = parseCssRuleBlocks(content)
  if (!blocks.length) return null

  const lines = content.split('\n')
  const include = new Set<number>()

  for (let i = 0; i < Math.min(25, lines.length); i++) {
    const l = lines[i]
    if (/^@(?:import|charset|layer)/.test(l.trim()) || /^:root\b/.test(l.trim())) {
      include.add(i + 1)
    }
  }

  const specificTerms = [
    ...keywords.classes,
    ...keywords.ids,
    ...keywords.identifiers.filter((id) => id.length >= 3),
  ].map((t) => t.toLowerCase())

  let matched = 0
  for (const block of blocks) {
    const sel = block.selector.toLowerCase()
    const hit = specificTerms.some(
      (t) =>
        sel.includes(`.${t}`) ||
        sel.includes(`#${t}`) ||
        sel.includes(t) ||
        (t.length > 4 && sel.replace(/[^a-z0-9]/g, '').includes(t.replace(/[^a-z0-9]/g, '')))
    )
    if (hit) {
      matched++
      for (let ln = block.startLine; ln <= block.endLine; ln++) include.add(ln)
    }
  }

  if (!matched && keywords.properties.length) {
    for (const block of blocks) {
      const body = lines.slice(block.startLine - 1, block.endLine).join('\n').toLowerCase()
      const sel = block.selector.toLowerCase()
      const classHint = keywords.classes.some((c) => sel.includes(c))
      const propHit = keywords.properties.some((p) => body.includes(`${p}:`))
      if (classHint && propHit) {
        matched++
        for (let ln = block.startLine; ln <= block.endLine; ln++) include.add(ln)
      }
    }
  }

  if (!matched) return null

  const ranges = lineSetToRanges(include, lines.length)
  return { ranges, strategy: 'css-rules' }
}

function lineSetToRanges(lineSet: Set<number>, maxLine: number): Array<[number, number]> {
  const sorted = [...lineSet].filter((n) => n >= 1 && n <= maxLine).sort((a, b) => a - b)
  if (!sorted.length) return []

  const ranges: Array<[number, number]> = []
  let start = sorted[0]
  let end = sorted[0]

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] <= end + 2) {
      end = sorted[i]
    } else {
      ranges.push([start, end])
      start = sorted[i]
      end = sorted[i]
    }
  }
  ranges.push([start, end])
  return ranges
}

function formatLineRanges(ranges: Array<[number, number]>): string {
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

function collectJsxSliceLines(
  content: string,
  path: string,
  task: string
): Array<[number, number]> {
  const lines = content.split('\n')
  const include = new Set<number>()
  const analysis = analyzeReactFile(path, content)
  const keywords = extractTaskKeywords(task)

  for (const ln of analysis.importLines) {
    include.add(ln)
    if (ln > 1) include.add(ln - 1)
  }

  if (analysis.importLines.length) {
    const lastImport = analysis.importLines[analysis.importLines.length - 1]
    for (let ln = 1; ln <= lastImport; ln++) include.add(ln)
  }

  for (const ln of analysis.hookLines) {
    for (let d = -2; d <= 3; d++) include.add(ln + d)
  }

  const skipIds = new Set([
    'app',
    'tsx',
    'jsx',
    'react',
    'update',
    'change',
    'edit',
    'the',
    'and',
    'with',
  ])
  const pathBase = path.split('/').pop()?.replace(/\.\w+$/i, '').toLowerCase() ?? ''
  const matchTerms = [
    ...keywords.classes,
    ...keywords.ids,
    ...keywords.identifiers.filter((id) => {
      const lower = id.toLowerCase()
      if (skipIds.has(lower) || lower === pathBase) return false
      return id.length >= 4 || /[A-Z]/.test(id)
    }),
  ]

  let returnHits = 0
  if (analysis.returnBlockStart && analysis.returnBlockEnd) {
    for (let ln = analysis.returnBlockStart; ln <= analysis.returnBlockEnd; ln++) {
      const line = lines[ln - 1] ?? ''
      const lower = line.toLowerCase()
      if (matchTerms.some((t) => lower.includes(t.toLowerCase()))) {
        returnHits++
        for (let d = -3; d <= 4; d++) include.add(ln + d)
      }
    }
    if (!returnHits) {
      for (let ln = analysis.returnBlockStart; ln <= analysis.returnBlockEnd; ln++) {
        include.add(ln)
      }
    } else {
      include.add(analysis.returnBlockStart)
      if (analysis.returnBlockEnd) include.add(analysis.returnBlockEnd)
    }
  }

  const compLineIdx = lines.findIndex((l) =>
    /export\s+default\s+function|export\s+function\s+\w+|const\s+\w+\s*=\s*\(/.test(l)
  )
  if (compLineIdx >= 0) {
    for (let d = 0; d <= 6; d++) include.add(compLineIdx + 1 + d)
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lower = line.toLowerCase()
    for (const term of matchTerms) {
      if (term.length < 3) continue
      if (
        lower.includes(term.toLowerCase()) ||
        lower.includes(`'${term}'`) ||
        lower.includes(`"${term}"`) ||
        lower.includes(`\`${term}\``)
      ) {
        for (let d = -4; d <= 10; d++) include.add(i + 1 + d)
      }
    }
    for (const cls of keywords.classes) {
      if (lower.includes(`className`) && lower.includes(cls)) {
        for (let d = -4; d <= 10; d++) include.add(i + 1 + d)
      }
    }
  }

  for (const ln of analysis.hookLines) {
    const line = lines[ln - 1] ?? ''
    if (/\b(useState|useEffect|useMemo|useCallback|useRef)\b/.test(line)) {
      for (let d = -1; d <= 5; d++) include.add(ln + d)
    }
  }

  const handlerRe = /\b(on[A-Z]\w*|handle[A-Z]\w*)\s*=/
  for (let i = 0; i < lines.length; i++) {
    if (handlerRe.test(lines[i])) {
      for (let d = -2; d <= 12; d++) include.add(i + 1 + d)
    }
  }

  if (analysis.returnBlockEnd) {
    const cap = analysis.returnBlockEnd + 2
    for (const ln of [...include]) {
      if (ln > cap) include.delete(ln)
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const secondary = lines[i].match(/^export\s+function\s+(\w+)/)
    if (!secondary) continue
    if (
      analysis.componentName &&
      secondary[1] === analysis.componentName
    ) {
      continue
    }
    if (task.toLowerCase().includes(secondary[1].toLowerCase())) continue
    for (const ln of [...include]) {
      if (ln >= i + 1) include.delete(ln)
    }
  }

  return lineSetToRanges(include, lines.length)
}

function buildSlicedContent(
  path: string,
  content: string,
  ranges: Array<[number, number]>,
  _strategy: FileSliceStrategy
): string {
  const lines = content.split('\n')
  const parts: string[] = [fileHeader(path), SLICE_START]

  for (let i = 0; i < ranges.length; i++) {
    const [start, end] = ranges[i]
    if (i > 0) {
      const prevEnd = ranges[i - 1][1]
      if (start > prevEnd + 1) {
        parts.push(`\n/* … lines ${prevEnd + 1}-${start - 1} omitted … */\n`)
      }
    }
    parts.push(lines.slice(start - 1, end).join('\n'))
  }

  parts.push(SLICE_END)

  const omitted = lines.length - ranges.reduce((sum, [a, b]) => sum + (b - a + 1), 0)
  if (omitted > 0) {
    parts.push(`[${omitted} lines of unrelated code omitted]`)
  }

  return parts.join('\n')
}

function sliceContentByRanges(
  path: string,
  content: string,
  ranges: Array<[number, number]>,
  strategy: FileSliceStrategy
): SliceFileResult {
  const originalChars = content.length
  const lines = content.split('\n')
  const includedText = ranges
    .map(([a, b]) => lines.slice(a - 1, b).join('\n'))
    .join('\n')

  if (!ranges.length || includedText.length / originalChars >= FULL_FILE_CHAR_RATIO) {
    return fullFileResult(path, content, 'escalated-full')
  }

  const sliced = buildSlicedContent(path, content, ranges, strategy)
  const diagnostics: FileSliceDiagnostics = {
    path,
    originalChars,
    slicedChars: sliced.length,
    reductionPercent: reductionPercent(originalChars, sliced.length),
    strategy,
    lineRanges: formatLineRanges(ranges),
  }

  return { content: sliced, diagnostics, usedFullFile: false }
}

function fullFileResult(
  path: string,
  content: string,
  strategy: FileSliceStrategy = 'full'
): SliceFileResult {
  const wrapped = `${fileHeader(path)}\n${SLICE_START}\n${content}\n${SLICE_END}`
  const diagnostics: FileSliceDiagnostics = {
    path,
    originalChars: content.length,
    slicedChars: wrapped.length,
    reductionPercent: 0,
    strategy,
  }
  return { content: wrapped, diagnostics, usedFullFile: true }
}

/** Selectively slice a file for cloud prompts — imports + relevant regions only. */
export function sliceFileForCloud(opts: SliceFileOptions): SliceFileResult {
  const { path, content, task, forceFull } = opts

  if (shouldEscalateToFullFile(path, content, task, forceFull)) {
    return fullFileResult(path, content, forceFull ? 'full' : 'escalated-full')
  }

  if (/\.(css|scss)$/i.test(path)) {
    const css = sliceCssFile(path, content, task)
    if (css) return sliceContentByRanges(path, content, css.ranges, css.strategy)
    return fullFileResult(path, content, 'escalated-full')
  }

  if (isReactFile(path)) {
    const ranges = collectJsxSliceLines(content, path, task)
    if (ranges.length) {
      return sliceContentByRanges(path, content, ranges, 'jsx-region')
    }
    return fullFileResult(path, content, 'escalated-full')
  }

  return fullFileResult(path, content, 'full')
}

const READ_FILE_BODY_RE =
  /^(Read [\w./-]+\.\w+ \(\d+ lines\)[^\n]*\n)([\s\S]*)$/m

/** Slice embedded read_file payloads inside chat messages. */
export function applyFileSlicingToMessages(
  messages: Array<{ role: string; content: string }>,
  task: string,
  opts?: { forceFull?: boolean }
): { messages: Array<{ role: string; content: string }>; diagnostics: FileSliceDiagnostics[] } {
  const diagnostics: FileSliceDiagnostics[] = []
  if (!task.trim()) return { messages, diagnostics }

  const out = messages.map((msg) => {
    if (!msg.content.includes('Read ') || msg.content.includes(SLICE_START)) {
      return msg
    }

    const match = msg.content.match(READ_FILE_BODY_RE)
    if (!match) return msg

    const prefix = match[1]
    let body = match[2]
    const pathMatch = prefix.match(/Read ([\w./-]+\.\w+) /)
    if (!pathMatch) return msg

    const path = pathMatch[1]
    const semanticSplit = body.indexOf('\n\n')
    let semantic = ''
    if (semanticSplit >= 0 && body.slice(0, semanticSplit).includes('REACT EDIT')) {
      semantic = body.slice(0, semanticSplit + 2)
      body = body.slice(semanticSplit + 2)
    }

    const sliced = sliceFileForCloud({
      path,
      content: body.trim(),
      task,
      forceFull: opts?.forceFull,
    })
    diagnostics.push(sliced.diagnostics)

    return {
      ...msg,
      content: `${prefix}${semantic}${sliced.content}\n\n${formatSliceDiagnosticsLine(sliced.diagnostics)}`,
    }
  })

  return { messages: out, diagnostics }
}

export function aggregateSliceReduction(
  diagnostics: FileSliceDiagnostics[]
): { totalOriginal: number; totalSliced: number; reductionPercent: number } {
  const totalOriginal = diagnostics.reduce((s, d) => s + d.originalChars, 0)
  const totalSliced = diagnostics.reduce((s, d) => s + d.slicedChars, 0)
  return {
    totalOriginal,
    totalSliced,
    reductionPercent: reductionPercent(totalOriginal, totalSliced),
  }
}
