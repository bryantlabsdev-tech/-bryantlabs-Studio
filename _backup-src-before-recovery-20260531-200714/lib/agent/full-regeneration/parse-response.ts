import { extractJsonObject } from '@/lib/agent/parse'
import { analyzeResponseShape } from '@/lib/agent/tool-loop/tool-loop-parse'
import type {
  FullRegenModelPayload,
  FullRegenParseMode,
} from '@/lib/agent/full-regeneration/types'
import { sanitizeAndExtractTsx } from '@/lib/agent/full-regeneration/sanitize'

export interface ParsedFullRegenResponse {
  fullContent: string
  summary: string
  parseMode: FullRegenParseMode
}

function unwrapFullContentField(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 20) return value
  return null
}

/** Parse strict JSON contract or wrap plain TSX into fullContent. */
export function parseFullRegenModelResponse(
  raw: string,
  _defaultPath: string
): ParsedFullRegenResponse | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const shape = analyzeResponseShape(trimmed)
  const objAttempt = extractJsonObject<FullRegenModelPayload>(trimmed)

  if (objAttempt.data && typeof objAttempt.data === 'object') {
    const payload = objAttempt.data as FullRegenModelPayload
    const fromField = unwrapFullContentField(payload.fullContent)
    if (fromField) {
      const { content } = sanitizeAndExtractTsx(fromField)
      return {
        fullContent: content,
        summary:
          typeof payload.summary === 'string' && payload.summary.trim()
            ? payload.summary.trim()
            : 'Full component regeneration',
        parseMode: 'json',
      }
    }
  }

  if (shape.kind === 'tsx_code' || shape.kind === 'markdown' || looksLikeRawTsx(trimmed)) {
    const { content } = sanitizeAndExtractTsx(trimmed)
    if (content.length > 20) {
      return {
        fullContent: content,
        summary: 'Full component regeneration',
        parseMode: shape.kind === 'markdown' ? 'extracted' : 'plain_tsx',
      }
    }
  }

  const salvagePayload = objAttempt.data as FullRegenModelPayload | null
  if (salvagePayload?.fullContent == null && trimmed.includes('fullContent')) {
    const salvaged = sanitizeAndExtractTsx(trimIncompleteJsonSalvage(trimmed))
    if (salvaged.content.length > 20) {
      return {
        fullContent: salvaged.content,
        summary: 'Full component regeneration',
        parseMode: 'extracted',
      }
    }
  }

  return null
}

function looksLikeRawTsx(text: string): boolean {
  return (
    /\bimport\s+.*from\s+['"]react['"]/i.test(text) ||
    (/export\s+default\s+function/i.test(text) && /<[A-Za-z]/.test(text)) ||
    (/<div[\s>]/.test(text) && /return\s*\(/.test(text))
  )
}

function trimIncompleteJsonSalvage(text: string): string {
  const m = text.match(/"fullContent"\s*:\s*"((?:\\.|[^"\\])*)"/s)
  if (!m?.[1]) return text
  try {
    return JSON.parse(`"${m[1].replace(/"/g, '\\"')}"`) as string
  } catch {
    return m[1].replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"')
  }
}

export function resolveResponsePath(
  payloadPath: string | undefined,
  defaultPath: string
): string {
  const p = (payloadPath ?? defaultPath).replace(/\\/g, '/').trim()
  return p || defaultPath
}
