/** Diagnostics when planner JSON extraction fails after retries. */
export interface PlannerParseDiagnosticsState {
  phase: 'plan'
  parseAttempts: number
  schemaErrors: string[]
  extractErrors: string[]
  extractNotes: string[]
  schemaWarnings: string[]
  /** Truncated raw model response for debugging */
  rawResponse: string
  repaired: boolean
  provider?: 'groq'
  headline?: string
}

export const MAX_PLANNER_RAW_IN_DIAGNOSTICS = 12_000

export function truncatePlannerRaw(raw: string): string {
  if (raw.length <= MAX_PLANNER_RAW_IN_DIAGNOSTICS) return raw
  return `${raw.slice(0, MAX_PLANNER_RAW_IN_DIAGNOSTICS)}\n… [truncated]`
}

const SENSITIVE_PREVIEW_PATTERNS: RegExp[] = [
  /\bgsk_[a-zA-Z0-9]{8,}\b/g,
  /\bsk-[a-zA-Z0-9]{8,}\b/g,
  /\bAIza[a-zA-Z0-9_-]{8,}\b/g,
]

/** Sanitized preview for planner parse diagnostics (no API keys). */
export function sanitizePlannerRawPreview(raw: string, maxLen = 2_000): string {
  let s = raw
  for (const re of SENSITIVE_PREVIEW_PATTERNS) {
    s = s.replace(re, '[REDACTED]')
  }
  if (s.length <= maxLen) return s
  return `${s.slice(0, maxLen)}\n… [preview truncated]`
}
