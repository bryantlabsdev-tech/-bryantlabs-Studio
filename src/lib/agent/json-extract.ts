/**
 * Robust JSON object extraction from LLM responses (prose, fences, trailing text).
 */

export interface JsonExtractResult<T = unknown> {
  data: T | null
  errors: string[]
  /** Extraction/repair notes (non-fatal) */
  notes: string[]
  repaired: boolean
  rawSlice?: string
}

export interface ExtractFirstJsonObjectOptions {
  /** Run trailing-comma / smart-quote / partial-balance repair variants */
  repair?: boolean
}

/** Find end index of balanced `{ ... }` starting at start (string-aware). */
export function findBalancedObjectEnd(text: string, start: number): number {
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escape) {
        escape = false
        continue
      }
      if (ch === '\\') {
        escape = true
        continue
      }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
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

/** Extract content from first ```json or ``` fenced block, or all fenced blocks. */
export function extractFencedJsonBlocks(text: string): string[] {
  const blocks: string[] = []
  const re = /```(?:json)?\s*([\s\S]*?)```/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const inner = m[1]?.trim()
    if (inner) blocks.push(inner)
  }
  return blocks
}

function stripLeadingNoise(text: string): { candidate: string; notes: string[] } {
  const notes: string[] = []
  let s = text.trim()

  const fences = extractFencedJsonBlocks(s)
  if (fences.length > 0) {
    s = fences.find((b) => b.includes('{')) ?? fences[0]!
    notes.push('Used fenced ```json block')
  }

  const before = s
  s = s.replace(/^[^{[]*?(?=[{[])/s, '').trim()
  if (s !== before.trim()) notes.push('Stripped leading prose before JSON')

  return { candidate: s, notes }
}

function unescapeJsonStringLiterals(jsonStr: string): string {
  return jsonStr.replace(/"((?:[^"\\]|\\.)*)"/g, (_match, inner: string) => {
    if (!inner.includes('\\n') && !inner.includes('\\t')) {
      return `"${inner}"`
    }
    const unescaped = inner
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
    return `"${unescaped.replace(/"/g, '\\"')}"`
  })
}

export function shouldTrySingleQuoteRepair(jsonStr: string): boolean {
  if (!jsonStr.includes("'")) return false
  if (/"[a-zA-Z_][\w]*"\s*:/.test(jsonStr)) return false
  return /'[a-zA-Z_][\w]*'\s*:/.test(jsonStr)
}

function repairJsonTextVariants(jsonStr: string): string[] {
  const variants = [jsonStr]
  variants.push(
    jsonStr
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']')
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2018\u2019]/g, "'")
  )
  variants.push(unescapeJsonStringLiterals(jsonStr))
  if (shouldTrySingleQuoteRepair(jsonStr)) {
    variants.push(jsonStr.replace(/'/g, '"'))
  }
  return [...new Set(variants)]
}

/** Close truncated `{` objects/arrays when the model stopped mid-response. */
function tryClosePartialObject(slice: string): string | null {
  const start = slice.indexOf('{')
  if (start < 0) return null
  if (findBalancedObjectEnd(slice, start) >= start) return null

  let braceDepth = 0
  let bracketDepth = 0
  let inString = false
  let escape = false
  for (let i = start; i < slice.length; i++) {
    const ch = slice[i]
    if (inString) {
      if (escape) {
        escape = false
        continue
      }
      if (ch === '\\') {
        escape = true
        continue
      }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') braceDepth++
    else if (ch === '}') braceDepth--
    else if (ch === '[') bracketDepth++
    else if (ch === ']') bracketDepth--
  }
  if (braceDepth <= 0 && bracketDepth <= 0) return null
  return slice + ']'.repeat(Math.max(0, bracketDepth)) + '}'.repeat(Math.max(0, braceDepth))
}

function tryParseObject<T>(jsonStr: string, lightRepair: boolean): T | null {
  const variants = lightRepair ? repairJsonTextVariants(jsonStr) : [jsonStr]
  for (const attempt of variants) {
    try {
      const parsed = JSON.parse(attempt) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T
      }
    } catch {
      /* try next variant */
    }
  }
  return null
}

/**
 * Extract the first JSON object from model text.
 * Supports fenced ```json blocks, prose prefixes, balanced brace slicing,
 * and optional lightweight repair.
 */
export function extractFirstJsonObject<T = unknown>(
  text: string,
  options?: ExtractFirstJsonObjectOptions
): JsonExtractResult<T> {
  const errors: string[] = []
  const notes: string[] = []
  const repair = options?.repair ?? false

  const trimmed = text.trim()
  if (!trimmed) {
    return { data: null, errors: ['Empty model response'], notes, repaired: false }
  }

  const sources: string[] = []
  const fences = extractFencedJsonBlocks(trimmed)
  if (fences.length) sources.push(...fences)
  sources.push(trimmed)

  for (const source of sources) {
    const { candidate, notes: stripNotes } = stripLeadingNoise(source)
    notes.push(...stripNotes)

    const start = candidate.indexOf('{')
    if (start === -1) continue

    const end = findBalancedObjectEnd(candidate, start)
    let slice: string
    if (end >= start) {
      slice = candidate.slice(start, end + 1)
      if (end < candidate.length - 1) {
        notes.push('Ignored trailing text after JSON object')
      }
    } else if (repair) {
      const partial = tryClosePartialObject(candidate.slice(start))
      if (!partial) {
        errors.push('Unbalanced JSON object braces')
        continue
      }
      slice = partial
      notes.push('Closed truncated JSON object (partial extraction)')
    } else {
      errors.push('Unbalanced JSON object braces')
      continue
    }

    const basic = tryParseObject<T>(slice, repair)
    if (basic) {
      return {
        data: basic,
        errors,
        notes,
        repaired: repair,
        rawSlice: slice,
      }
    }

    if (repair) {
      const closed = tryClosePartialObject(slice) ?? slice
      const repaired = tryParseObject<T>(closed, true)
      if (repaired) {
        notes.push('JSON repair pass succeeded')
        return {
          data: repaired,
          errors,
          notes,
          repaired: true,
          rawSlice: closed,
        }
      }
      errors.push('Object JSON parse failed after repair pass')
    } else {
      try {
        JSON.parse(slice)
      } catch {
        errors.push('Object JSON parse failed')
      }
    }
  }

  if (!errors.includes('No JSON object found in response')) {
    errors.push('No JSON object found in response')
  }

  return { data: null, errors, notes, repaired: false }
}
