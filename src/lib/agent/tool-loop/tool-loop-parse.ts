import { extractFirstJsonObject } from '@/lib/agent/json-extract'
import { resolveAgentToolName, VALID_TOOLS_PROMPT_LIST } from '@/lib/agent/tool-loop/tool-names'

export const MAX_PARSE_RETRIES_CONSECUTIVE = 2
export const MAX_PARSE_FAILURES_PER_RUN = 4
export const PARSE_FAILURE_STEP_ID = 'tool-loop-parse-failure'

export const STRICT_TOOL_ONLY_REMINDER = `TOOL-ONLY MODE (mandatory):
Return ONLY valid JSON. No markdown. No prose. No explanations. No code fences. No TSX source code outside JSON strings.
Start with { and end with }.`

export const TOOL_JSON_EXAMPLES = `Examples (copy shape exactly — one object per response):
{ "tool": "read_file", "args": { "path": "src/App.tsx" } }
{ "tool": "edit_file", "args": { "path": "src/App.tsx", "find": "old line", "replace": "new line", "summary": "fix button" } }
{ "tool": "edit_file", "args": { "path": "src/App.tsx", "fullContent": "...", "allowFullRewrite": true, "summary": "full replace" } }
{ "tool": "run_terminal", "args": { "command": "npm run build" } }
{ "tool": "done", "args": { "summary": "task complete" }, "done": true }`

export type ModelCapabilityTier = 'recommended' | 'acceptable' | 'weak' | 'unknown'

export interface ModelCapabilityProfile {
  tier: ModelCapabilityTier
  model: string
  warning: string | null
  recommendedAlternatives: string[]
  /** After repeated parse failures, use guided/deterministic mode only */
  guidedMode: boolean
}

const RECOMMENDED_MODELS = [
  'qwen2.5-coder:7b',
  'qwen2.5-coder:14b',
  'deepseek-coder-v2',
  'deepseek-coder',
  'codellama',
  'llama3.1:8b',
  'llama3-instruct',
]

const RECOMMENDED_MODEL_PATTERNS = [
  /qwen2\.5-coder:(7b|14b|32b)/i,
  /qwen2\.5-coder:latest/i,
  /llama3\.1:8b/i,
  /llama3[.:]instruct/i,
  /deepseek-coder/i,
  /codellama/i,
  /starcoder/i,
]

const WEAK_MODEL_PATTERNS = [
  /:1b$/i,
  /:1\.8b$/i,
  /:2b$/i,
  /:3b$/i,
  /gemma:2b/i,
  /phi[23]?:mini/i,
  /tinyllama/i,
  /mistral:7b-instruct-v0\.2-q4/i,
]

export interface ResponseShapeAnalysis {
  kind: 'json_candidate' | 'prose' | 'tsx_code' | 'markdown' | 'empty'
  preview: string
}

/** Classify raw model output before parse — helps telemetry and guided mode. */
export function analyzeResponseShape(text: string): ResponseShapeAnalysis {
  const trimmed = text.trim()
  if (!trimmed) return { kind: 'empty', preview: '' }

  const preview = trimmed.slice(0, 200)
  const firstBrace = trimmed.indexOf('{')
  if (firstBrace > 0 && firstBrace < 80) {
    const lead = trimmed.slice(0, firstBrace)
    if (/^here|^sure|^i\s+will|^let\s+me/i.test(lead)) {
      return { kind: 'prose', preview }
    }
  }

  if (/^```/m.test(trimmed) && !/^\s*\{/.test(trimmed)) {
    return { kind: 'markdown', preview }
  }

  const looksLikeTsx =
    /\bimport\s+.*from\s+['"]react['"]/i.test(trimmed) ||
    (/export\s+default\s+function/i.test(trimmed) && /<[A-Za-z]/.test(trimmed)) ||
    (/<div[\s>]/.test(trimmed) && /return\s*\(/.test(trimmed) && !/"tool"\s*:/.test(trimmed.slice(0, 400)))

  if (looksLikeTsx && !/"tool"\s*:/i.test(trimmed)) {
    return { kind: 'tsx_code', preview }
  }

  if (firstBrace === -1 && !/"tool"\s*:/i.test(trimmed)) {
    return { kind: 'prose', preview }
  }

  return { kind: 'json_candidate', preview }
}

export function getModelCapabilityProfile(
  model: string,
  opts?: { parseFailuresThisRun?: number; consecutiveParseFailures?: number }
): ModelCapabilityProfile {
  const m = model.trim()
  const failures = opts?.parseFailuresThisRun ?? 0
  const consecutive = opts?.consecutiveParseFailures ?? 0
  const guidedMode = failures >= 2 || consecutive >= MAX_PARSE_RETRIES_CONSECUTIVE

  if (RECOMMENDED_MODEL_PATTERNS.some((re) => re.test(m))) {
    return {
      tier: 'recommended',
      model: m,
      warning: guidedMode
        ? 'Model parse reliability degraded this run — using guided mode.'
        : null,
      recommendedAlternatives: [],
      guidedMode,
    }
  }

  if (WEAK_MODEL_PATTERNS.some((re) => re.test(m))) {
    return {
      tier: 'weak',
      model: m,
      warning: `Model "${m}" often returns prose/TSX instead of tool JSON. Switch to ${RECOMMENDED_MODELS.slice(0, 2).join(' or ')}.`,
      recommendedAlternatives: RECOMMENDED_MODELS,
      guidedMode: true,
    }
  }

  if (!/coder|code|llama3|deepseek|starcoder/i.test(m) && /:(3b|7b)$/i.test(m)) {
    return {
      tier: 'acceptable',
      model: m,
      warning: guidedMode
        ? 'Tool JSON parse struggling — try qwen2.5-coder:7b for reliable tool calls.'
        : 'General chat models may mix code with tool JSON. Prefer a coding model.',
      recommendedAlternatives: RECOMMENDED_MODELS,
      guidedMode,
    }
  }

  return {
    tier: 'unknown',
    model: m,
    warning: guidedMode
      ? 'Repeated invalid tool JSON — switch to qwen2.5-coder:7b or enable a built-in template task.'
      : null,
    recommendedAlternatives: RECOMMENDED_MODELS,
    guidedMode,
  }
}

export function getToolModelQualityWarning(model: string): string | null {
  return getModelCapabilityProfile(model).warning
}

export class ParseFailureTracker {
  private consecutive = 0
  private total = 0
  private proseCount = 0
  private tsxCount = 0

  recordFailure(shape?: ResponseShapeAnalysis): {
    consecutive: number
    total: number
    hitConsecutiveCap: boolean
    hitTotalCap: boolean
    shouldUseGuidedMode: boolean
  } {
    this.consecutive += 1
    this.total += 1
    if (shape?.kind === 'prose' || shape?.kind === 'markdown') this.proseCount += 1
    if (shape?.kind === 'tsx_code') this.tsxCount += 1
    return {
      consecutive: this.consecutive,
      total: this.total,
      hitConsecutiveCap: this.consecutive > MAX_PARSE_RETRIES_CONSECUTIVE,
      hitTotalCap: this.total >= MAX_PARSE_FAILURES_PER_RUN,
      shouldUseGuidedMode: this.total >= 2,
    }
  }

  resetConsecutive(): void {
    this.consecutive = 0
  }

  get totalFailures(): number {
    return this.total
  }

  get proseFailures(): number {
    return this.proseCount
  }

  get tsxFailures(): number {
    return this.tsxCount
  }
}

export { findBalancedObjectEnd, shouldTrySingleQuoteRepair } from '@/lib/agent/json-extract'

/**
 * JSON sandwich extraction — first balanced object, repair pass, ignore trailing prose.
 */
export function extractAndRepairToolJson(text: string): {
  data: Record<string, unknown> | null
  errors: string[]
  shape: ResponseShapeAnalysis
} {
  const errors: string[] = []
  const shape = analyzeResponseShape(text)

  if (shape.kind === 'empty') {
    return { data: null, errors: ['Empty model response'], shape }
  }

  if (shape.kind === 'tsx_code') {
    return {
      data: null,
      errors: ['Response is TSX/component code, not tool JSON'],
      shape,
    }
  }

  const extracted = extractFirstJsonObject<Record<string, unknown>>(text, { repair: true })
  if (extracted.notes.length) errors.push(...extracted.notes)
  if (extracted.errors.length) errors.push(...extracted.errors)

  const obj = extracted.data
  if (obj && typeof obj.tool === 'string') {
    return { data: obj, errors, shape }
  }
  if (obj && typeof obj === 'object') {
    errors.push('JSON object missing "tool" field')
  }

  return { data: null, errors, shape }
}

export function buildParseRepairPrompt(opts: {
  consecutive: number
  total: number
  rawPreview: string
  modelWarning?: string | null
  shape?: ResponseShapeAnalysis
}): string {
  const parts = [
    'PARSE ERROR — your last response was not valid tool JSON.',
    '',
    STRICT_TOOL_ONLY_REMINDER,
    '',
    'Return ONLY valid JSON with one of these tools:',
    VALID_TOOLS_PROMPT_LIST + '.',
    '',
    TOOL_JSON_EXAMPLES,
    '',
    `Parse failures this run: ${opts.total} (consecutive: ${opts.consecutive}).`,
  ]

  if (opts.shape?.kind === 'tsx_code') {
    parts.push('', 'You returned React/TSX source code. Put code ONLY inside edit_file args as escaped strings — not as raw output.')
  } else if (opts.shape?.kind === 'prose') {
    parts.push('', 'You returned prose. Output a single JSON object only.')
  }

  if (opts.modelWarning) {
    parts.push('', opts.modelWarning)
  }
  if (opts.rawPreview) {
    parts.push('', 'Invalid response preview:', opts.rawPreview.slice(0, 400))
  }
  return parts.join('\n')
}

export function buildParseCapExceededMessage(
  total: number,
  profile?: ModelCapabilityProfile
): string {
  const alt = profile?.recommendedAlternatives?.slice(0, 2).join(' or ') ?? 'qwen2.5-coder:7b'
  return `Model failed to return valid tool JSON (${total} parse failures). Switch to a coding model (e.g. ${alt}) or retry with a narrower task objective.`
}

export function extractInvalidToolName(raw: string): string | null {
  const match = raw.match(/"tool"\s*:\s*"([^"]+)"/i)
  if (!match?.[1]) return null
  if (!resolveAgentToolName(match[1]).tool) return match[1]
  return null
}
