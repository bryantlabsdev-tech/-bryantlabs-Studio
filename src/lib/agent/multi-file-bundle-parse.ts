import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export const BUNDLE_PARSE_NO_FILES = 'bundle_parse_no_files'
export const JSON_TRUNCATED_CODE = 'json_truncated'

export function isJsonTruncationParseError(error?: string): boolean {
  if (!error) return false
  const e = error.toLowerCase()
  return (
    e.includes('unterminated string') ||
    e.includes('unexpected end of json') ||
    e.includes('unexpected end of input') ||
    (e.includes('expected') && e.includes('json'))
  )
}

export function classifyBundleParseFailureReason(
  result: Pick<MultiFileBundleParseResult, 'ok' | 'errors'> & {
    diagnostics: BundleParseDiagnostics
  }
): string {
  if (
    !result.ok &&
    result.diagnostics.directJsonParseAttempted &&
    !result.diagnostics.directJsonParsePassed &&
    isJsonTruncationParseError(result.diagnostics.directJsonParseError)
  ) {
    return JSON_TRUNCATED_CODE
  }
  return result.errors[0] ?? BUNDLE_PARSE_NO_FILES
}

export interface ParsedBundleFile {
  path: string
  content: string
}

export interface MultiFileBundleParseResult {
  ok: boolean
  files: ParsedBundleFile[]
  errors: string[]
}

export interface BundleParseDiagnostics {
  rawResponseChars: number
  responseStartsWith: string
  containsJsonFence: boolean
  containsFilesKey: boolean
  extractedJsonChars: number
  directJsonParseAttempted: boolean
  directJsonParsePassed: boolean
  directJsonParseError?: string
}

export function collectBundleParseDiagnostics(
  raw: string,
  opts?: {
    extractedJson?: string
    directJsonParseAttempted?: boolean
    directJsonParsePassed?: boolean
    directJsonParseError?: string
  }
): BundleParseDiagnostics {
  const trimmed = raw.trim()
  const preview = trimmed.slice(0, 48).replace(/\s+/g, ' ')
  return {
    rawResponseChars: raw.length,
    responseStartsWith: preview,
    containsJsonFence: /```(?:json)?/i.test(raw),
    containsFilesKey: /["']files["']\s*:/i.test(raw),
    extractedJsonChars: opts?.extractedJson?.length ?? 0,
    directJsonParseAttempted: opts?.directJsonParseAttempted ?? false,
    directJsonParsePassed: opts?.directJsonParsePassed ?? false,
    directJsonParseError: opts?.directJsonParseError,
  }
}

export function formatBundleParseDiagnosticLog(d: BundleParseDiagnostics): string {
  const parts = [
    `rawResponseChars=${d.rawResponseChars}`,
    `responseStartsWith=${JSON.stringify(d.responseStartsWith)}`,
    `containsJsonFence=${d.containsJsonFence}`,
    `containsFilesKey=${d.containsFilesKey}`,
    `directJsonParseAttempted=${d.directJsonParseAttempted}`,
    `directJsonParsePassed=${d.directJsonParsePassed}`,
    `extractedJsonChars=${d.extractedJsonChars}`,
  ]
  if (d.directJsonParseError) {
    parts.push(`directJsonParseError=${JSON.stringify(d.directJsonParseError.slice(0, 120))}`)
  }
  return parts.join(' ')
}

function normalizeBundlePath(raw: string): string | null {
  const p = raw.trim().replace(/^\.?\//, '')
  const norm = normalizeRepoPath(p.startsWith('src/') ? p : `src/${p}`)
  return norm ?? null
}

function basenameOf(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] ?? path
}

/** Match planned path when model returns filename only (e.g. App.tsx). */
export function matchPlannedBundlePath(
  pathRaw: string,
  allowedPaths: string[]
): string | null {
  const raw = pathRaw.trim()
  if (!raw) return null

  const allowed = allowedPaths
    .map((p) => normalizeRepoPath(p))
    .filter((p): p is string => !!p)

  const matchByBasename = (base: string): string | null => {
    if (!base) return null
    const exactBase = allowed.find((p) => basenameOf(p) === base)
    if (exactBase) return exactBase
    return (
      allowed.find((p) => basenameOf(p).toLowerCase() === base.toLowerCase()) ?? null
    )
  }

  if (!raw.includes('/') && !raw.includes('\\')) {
    const fromName = matchByBasename(raw.replace(/^\.?\//, ''))
    if (fromName) return fromName
  }

  const direct = normalizeBundlePath(pathRaw)
  if (direct && allowed.includes(direct)) return direct

  const base = basenameOf(raw.replace(/^\.?\//, ''))
  return matchByBasename(base)
}

function tryParseJsonValue(text: string): { data: unknown } | { error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { error: 'empty' }
  try {
    return { data: JSON.parse(trimmed) as unknown }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/** Extract a balanced {...} or [...] slice respecting JSON string escapes. */
export function extractBalancedJsonSlice(text: string, startIdx = 0): string | null {
  const open = text[startIdx]
  const close = open === '{' ? '}' : open === '[' ? ']' : null
  if (!close) return null

  let depth = 0
  let inString = false
  let escape = false

  for (let i = startIdx; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      if (escape) escape = false
      else if (c === '\\') escape = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') {
      inString = true
      continue
    }
    if (c === open) depth++
    else if (c === close) {
      depth--
      if (depth === 0) return text.slice(startIdx, i + 1)
    }
  }
  return null
}

function normalizeSmartQuotesForJson(text: string): string {
  return text
    .replace(/\u201c/g, '"')
    .replace(/\u201d/g, '"')
    .replace(/\u2018/g, "'")
    .replace(/\u2019/g, "'")
}

interface BundleJsonParseAttempt {
  data: unknown
  extracted: string
}

interface DirectJsonParseMeta {
  attempted: boolean
  passed: boolean
  error?: string
  extracted?: string
}

function pushParseAttempt(
  attempts: BundleJsonParseAttempt[],
  seen: Set<string>,
  extracted: string
): void {
  if (seen.has(extracted)) return
  const parsed = tryParseJsonValue(extracted)
  if ('error' in parsed) return
  seen.add(extracted)
  attempts.push({ data: parsed.data, extracted })
}

/**
 * Parse bundle JSON — direct parse first when response starts with { or [,
 * then balanced brace extraction, then markdown / prose fallbacks.
 */
export function collectBundleJsonParseAttempts(raw: string): {
  attempts: BundleJsonParseAttempt[]
  direct: DirectJsonParseMeta
} {
  const trimmed = raw.trim()
  const attempts: BundleJsonParseAttempt[] = []
  const seen = new Set<string>()
  const direct: DirectJsonParseMeta = {
    attempted: false,
    passed: false,
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    direct.attempted = true
    const first = tryParseJsonValue(trimmed)
    if ('data' in first) {
      direct.passed = true
      direct.extracted = trimmed
      pushParseAttempt(attempts, seen, trimmed)
    } else {
      direct.error = first.error
      const balanced = extractBalancedJsonSlice(trimmed, 0)
      if (balanced) {
        const repaired = tryParseJsonValue(balanced)
        if ('data' in repaired) {
          direct.passed = true
          direct.extracted = balanced
          direct.error = undefined
          pushParseAttempt(attempts, seen, balanced)
        } else {
          direct.error = repaired.error
        }
      }

      if (!direct.passed) {
        const normalized = normalizeSmartQuotesForJson(trimmed)
        if (normalized !== trimmed) {
          const normParse = tryParseJsonValue(normalized)
          if ('data' in normParse) {
            direct.passed = true
            direct.extracted = normalized
            direct.error = undefined
            pushParseAttempt(attempts, seen, normalized)
          }
        }
      }
    }
  }

  if (!attempts.length) {
    const fenced = stripMarkdownFences(raw).trim()
    if (fenced && fenced !== trimmed) {
      pushParseAttempt(attempts, seen, fenced)
    }
  }

  if (!attempts.length) {
    const jsonBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (jsonBlock?.[1]) {
      pushParseAttempt(attempts, seen, jsonBlock[1].trim())
    }
  }

  if (!attempts.length) {
    const objectStart = trimmed.indexOf('{')
    if (objectStart >= 0) {
      const balanced = extractBalancedJsonSlice(trimmed, objectStart)
      if (balanced) pushParseAttempt(attempts, seen, balanced)
    }
  }

  if (!attempts.length) {
    const arrayStart = trimmed.indexOf('[')
    if (arrayStart >= 0) {
      const balanced = extractBalancedJsonSlice(trimmed, arrayStart)
      if (balanced) pushParseAttempt(attempts, seen, balanced)
    }
  }

  return { attempts, direct }
}

export function normalizeBundleJsonData(data: unknown): unknown {
  if (Array.isArray(data)) return { files: data }
  return data
}

function extractFilesFromParsed(
  data: unknown,
  allowedPaths: string[]
): ParsedBundleFile[] {
  const normalized = normalizeBundleJsonData(data)
  if (!normalized || typeof normalized !== 'object') return []

  const list = Array.isArray(normalized)
    ? normalized
    : Array.isArray((normalized as Record<string, unknown>).files)
      ? ((normalized as Record<string, unknown>).files as unknown[])
      : []

  const out: ParsedBundleFile[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const pathRaw =
      typeof row.path === 'string'
        ? row.path
        : typeof row.file === 'string'
          ? row.file
          : typeof row.filename === 'string'
            ? row.filename
            : typeof row.name === 'string'
              ? row.name
              : ''
    const content =
      typeof row.content === 'string'
        ? row.content
        : typeof row.source === 'string'
          ? row.source
          : typeof row.code === 'string'
            ? row.code
            : ''
    const path =
      allowedPaths.length > 0
        ? matchPlannedBundlePath(pathRaw, allowedPaths)
        : normalizeBundlePath(pathRaw)
    if (!path || !content.trim()) continue
    out.push({ path, content: content.trimEnd() + '\n' })
  }
  return out
}

function filterToAllowedPaths(
  files: ParsedBundleFile[],
  allowedPaths: string[]
): { filtered: ParsedBundleFile[]; errors: string[] } {
  const allowed = new Set(
    allowedPaths.map((p) => normalizeRepoPath(p)).filter((p): p is string => !!p)
  )
  const errors: string[] = []
  const filtered: ParsedBundleFile[] = []
  for (const f of files) {
    if (!allowed.has(f.path)) {
      errors.push(`bundle_path_not_planned:${f.path}`)
      continue
    }
    filtered.push(f)
  }
  return { filtered, errors }
}

/**
 * Repair common model formatting issues, then parse bundle JSON.
 */
export function repairAndParseMultiFileBundleResponse(
  raw: string,
  allowedPaths: string[]
): MultiFileBundleParseResult & { diagnostics: BundleParseDiagnostics } {
  const { attempts, direct } = collectBundleJsonParseAttempts(raw)
  let lastExtracted = direct.extracted ?? ''

  for (const attempt of attempts) {
    lastExtracted = attempt.extracted
    const files = extractFilesFromParsed(attempt.data, allowedPaths)
    if (!files.length) continue

    const { filtered, errors } = filterToAllowedPaths(files, allowedPaths)
    const diagnostics = collectBundleParseDiagnostics(raw, {
      extractedJson: lastExtracted,
      directJsonParseAttempted: direct.attempted,
      directJsonParsePassed: direct.passed,
      directJsonParseError: direct.error,
    })
    if (filtered.length) {
      return { ok: true, files: filtered, errors, diagnostics }
    }
    if (errors.length) {
      return {
        ok: false,
        files: [],
        errors: errors.length ? errors : [BUNDLE_PARSE_NO_FILES],
        diagnostics,
      }
    }
  }

  const diagnostics = collectBundleParseDiagnostics(raw, {
    extractedJson: lastExtracted,
    directJsonParseAttempted: direct.attempted,
    directJsonParsePassed: direct.passed,
    directJsonParseError: direct.error,
  })
  return {
    ok: false,
    files: [],
    errors: [BUNDLE_PARSE_NO_FILES],
    diagnostics,
  }
}

/**
 * Parse a one-shot multi-file model response into path → content entries.
 */
export function parseMultiFileBundleResponse(
  raw: string,
  allowedPaths: string[]
): MultiFileBundleParseResult {
  const { diagnostics: _d, ...result } = repairAndParseMultiFileBundleResponse(raw, allowedPaths)
  return result
}

export function buildMultiFileBundleUserPrompt(
  objective: string,
  paths: string[],
  blueprintSummary: string,
  planBlock?: string,
  contractBlock?: string
): string {
  const pathList = paths.map((p) => `- ${p}`).join('\n')
  return [
    'Return ONLY valid JSON (no markdown fences, no commentary) with this shape:',
    '{"files":[{"path":"src/App.tsx","content":"..."},{"path":"src/index.css","content":"..."}]}',
    '',
    'Rules:',
    '- Include every listed path exactly once.',
    '- "content" is the full file source (escaped newlines as \\n in JSON).',
    '- Working React + TypeScript; real handlers and state; no Vite demo boilerplate.',
    '- Infer UI from the task only — no canned app templates.',
    '- Use local state/localStorage only unless the task requests a backend.',
    '- Native HTML + CSS only — no shadcn, no @/components/ui/*, no unplanned npm packages (lucide-react OK).',
    '- Import only from planned paths (relative imports); one shared entity type across all files.',
    '',
    contractBlock ?? '',
    contractBlock ? '' : undefined,
    planBlock ?? '',
    planBlock ? '' : undefined,
    `Blueprint: ${blueprintSummary}`,
    '',
    'Files to generate:',
    pathList,
    '',
    `Task: ${objective}`,
  ]
    .filter((line): line is string => line !== undefined)
    .join('\n')
}

export function summarizeBlueprintForPrompt(blueprint: {
  displayName: string
  purpose: string
  features: string[]
  files: { path: string; label: string }[]
  storage: string
}): string {
  return [
    `${blueprint.displayName}: ${blueprint.purpose.slice(0, 200)}`,
    `Features: ${blueprint.features.join('; ')}`,
    `Storage: ${blueprint.storage}`,
    `Modules: ${blueprint.files.map((f) => `${f.path} (${f.label})`).join(', ')}`,
  ].join(' | ')
}
