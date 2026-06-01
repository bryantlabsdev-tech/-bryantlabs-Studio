import type { AppSettings } from '@/types'
import { getModelCapabilityProfile } from '@/lib/agent/tool-loop/tool-loop-parse'

export const CHUNKED_CSS_REGENERATION_MESSAGE = 'Using chunked CSS regeneration'

export type CssRegenerationComplexity = 'low' | 'medium' | 'high'

export interface CssRegenerationBudget {
  bytes: number
  lines: number
  estimatedTokens: number
  complexity: CssRegenerationComplexity
  ruleBlocks: number
  mediaQueries: number
}

export type CssRegenerationMode = 'full' | 'chunked' | 'surgical_preferred'

export interface CssRegenerationStrategy {
  mode: CssRegenerationMode
  reason: string
  budget: CssRegenerationBudget
  statusMessage?: string
}

const LARGE_CSS_BYTES = 5_000
const LARGE_CSS_LINES = 280
const CHUNK_CSS_BYTES = 3_500
const WEAK_MODEL_MAX_FULL_BYTES = 1_800

const WEAK_CSS_MODEL_PATTERNS = [
  /qwen2\.5-coder:3b/i,
  /qwen2\.5:3b/i,
  /:3b$/i,
  /:1b$/i,
  /:2b$/i,
  /gemma:2b/i,
  /phi[23]?:mini/i,
  /tinyllama/i,
]

export function isCssFile(path: string): boolean {
  const p = path.replace(/\\/g, '/').toLowerCase()
  return p.endsWith('.css') || p.endsWith('.scss')
}

export function isWeakCssRegenerationModel(model: string, settings?: AppSettings): boolean {
  const m = (model || settings?.model || '').trim()
  if (!m) return false
  const profile = getModelCapabilityProfile(m)
  if (profile.tier === 'weak' || profile.guidedMode) return true
  return WEAK_CSS_MODEL_PATTERNS.some((re) => re.test(m))
}

export function isOllamaLocalForCss(settings?: AppSettings): boolean {
  if (!settings) return false
  if (settings.aiProvider !== 'ollama') return false
  const url = settings.ollamaBaseUrl?.trim() ?? ''
  return /localhost|127\.0\.0\.1/.test(url)
}

export function estimateCssRegenerationBudget(
  before: string,
  objective: string
): CssRegenerationBudget {
  const bytes = before.length
  const lines = before ? before.split('\n').length : 0
  const estimatedTokens = Math.ceil(bytes / 3.5)
  const ruleBlocks = (before.match(/\{[^{}]*\}/g) ?? []).length
  const mediaQueries = (before.match(/@media\b/gi) ?? []).length
  const combined = `${before}\n${objective}`

  let complexity: CssRegenerationComplexity = 'low'
  if (
    bytes >= LARGE_CSS_BYTES ||
    lines >= LARGE_CSS_LINES ||
    mediaQueries >= 4 ||
    ruleBlocks >= 80
  ) {
    complexity = 'high'
  } else if (
    bytes >= CHUNK_CSS_BYTES ||
    lines >= 120 ||
    /@layer|:has\(|grid-template|clamp\(|@keyframes/i.test(combined)
  ) {
    complexity = 'medium'
  }

  return {
    bytes,
    lines,
    estimatedTokens,
    complexity,
    ruleBlocks,
    mediaQueries,
  }
}

export function resolveCssRegenerationStrategy(opts: {
  budget: CssRegenerationBudget
  model: string
  settings?: AppSettings
  forceChunked?: boolean
}): CssRegenerationStrategy {
  const { budget, model, settings, forceChunked } = opts
  const weak = isWeakCssRegenerationModel(model, settings)
  const localOllama = isOllamaLocalForCss(settings)

  if (weak && budget.bytes >= LARGE_CSS_BYTES) {
    return {
      mode: 'surgical_preferred',
      reason: 'weak_model_large_stylesheet',
      budget,
    }
  }

  if (
    forceChunked ||
    budget.complexity === 'high' ||
    budget.bytes >= LARGE_CSS_BYTES ||
    (weak && budget.bytes >= WEAK_MODEL_MAX_FULL_BYTES) ||
    (localOllama && budget.bytes >= CHUNK_CSS_BYTES)
  ) {
    return {
      mode: 'chunked',
      reason: weak
        ? 'weak_model_chunked'
        : budget.complexity === 'high'
          ? 'high_complexity'
          : 'large_stylesheet',
      budget,
      statusMessage: CHUNKED_CSS_REGENERATION_MESSAGE,
    }
  }

  if (weak || localOllama) {
    return {
      mode: 'chunked',
      reason: weak ? 'weak_model' : 'local_ollama',
      budget,
      statusMessage: CHUNKED_CSS_REGENERATION_MESSAGE,
    }
  }

  return {
    mode: 'full',
    reason: 'standard_full_css',
    budget,
  }
}
