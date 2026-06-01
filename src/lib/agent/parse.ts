import {
  extractFencedJsonBlocks,
  extractFirstJsonObject,
  type JsonExtractResult,
} from '@/lib/agent/json-extract'

export type { JsonExtractResult }
export { extractFirstJsonObject, extractFencedJsonBlocks } from '@/lib/agent/json-extract'

export interface ParseAttempt {
  data: unknown | null
  errors: string[]
  notes?: string[]
  repaired?: boolean
}

function toParseAttempt<T>(result: JsonExtractResult<T>): ParseAttempt {
  return {
    data: result.data,
    errors: result.errors,
    notes: result.notes,
    repaired: result.repaired,
  }
}

export function extractJsonArray<T>(text: string): ParseAttempt {
  const errors: string[] = []
  const trimmed = text.trim()

  const fences = extractFencedJsonBlocks(trimmed)
  const candidate = fences.find((b) => b.includes('[')) ?? (fences[0]?.trim() ?? trimmed)

  const arrStart = candidate.indexOf('[')
  const arrEnd = candidate.lastIndexOf(']')
  if (arrStart !== -1 && arrEnd > arrStart) {
    try {
      return { data: JSON.parse(candidate.slice(arrStart, arrEnd + 1)) as T, errors }
    } catch (e) {
      errors.push(`Array JSON parse failed: ${e instanceof Error ? e.message : 'unknown'}`)
    }
  }

  return { data: null, errors }
}

export function extractJsonObject<T>(text: string): ParseAttempt {
  const result = extractFirstJsonObject<T>(text, { repair: true })
  return toParseAttempt(result)
}

/** Parse patch payload: array root, or { patches: [] }, or single object */
export function extractPatchPayload(text: string): ParseAttempt {
  const allErrors: string[] = []

  if (!text.trim()) {
    return { data: null, errors: ['Empty model response'] }
  }

  if (/^[\s\S]*```(?!json)/.test(text) && !text.includes('```json')) {
    allErrors.push('Response looks like markdown prose, not JSON')
  }

  const arr = extractJsonArray<unknown[]>(text)
  if (Array.isArray(arr.data)) {
    if (arr.data.length > 0) {
      return { data: { patches: arr.data }, errors: arr.errors }
    }
    allErrors.push('JSON array parsed but contained zero patches')
  } else {
    allErrors.push(...arr.errors)
  }

  type PatchWrapper = { patches?: unknown[]; suggestedCommands?: string[] }
  const obj = extractJsonObject<PatchWrapper>(text)
  const wrapper = obj.data as PatchWrapper | null
  if (wrapper && Array.isArray(wrapper.patches) && wrapper.patches.length > 0) {
    return { data: wrapper, errors: [...allErrors, ...obj.errors] }
  }
  allErrors.push(...obj.errors)

  if (wrapper && typeof wrapper === 'object' && 'file' in (wrapper as object)) {
    return { data: { patches: [wrapper] }, errors: allErrors }
  }

  const singleArr = arr.data
  if (singleArr && typeof singleArr === 'object' && !Array.isArray(singleArr) && 'file' in singleArr) {
    return { data: { patches: [singleArr] }, errors: allErrors }
  }

  return { data: null, errors: allErrors }
}
