import type { AIRequestKind, StreamOptions } from '@/lib/ai/types'

export type OutputBurstRisk = 'low' | 'medium' | 'high'

const DEFAULT_BY_KIND: Partial<Record<AIRequestKind, number>> = {
  full_regeneration: 4096,
  broad_rebuild: 4096,
  multi_file: 3072,
  patch: 2048,
  plan: 2048,
  parse_recovery: 1536,
  tool_loop: 1536,
  general: 1536,
  chat: 1024,
}

export function defaultNumPredictForKind(kind?: AIRequestKind): number {
  return DEFAULT_BY_KIND[kind ?? 'general'] ?? 1536
}

export function estimateOutputBurstRisk(options?: StreamOptions): OutputBurstRisk {
  const kind = options?.requestKind ?? 'general'
  if (
    kind === 'full_regeneration' ||
    kind === 'broad_rebuild' ||
    options?.broadRebuild ||
    options?.multiFile
  ) {
    return 'high'
  }
  if (kind === 'patch' || kind === 'plan' || kind === 'multi_file') return 'medium'
  return 'low'
}

/** Shrink max output tokens for a safer retry after throttling. */
export function applyReducedOutputOptions(options?: StreamOptions): StreamOptions {
  const base = options?.numPredict ?? defaultNumPredictForKind(options?.requestKind)
  return {
    ...options,
    numPredict: Math.max(384, Math.floor(base * 0.4)),
    isCloudRetry: true,
  }
}

/** Lightweight cloud pass — smaller output and tighter context via token saver. */
export function applyLightweightCloudOptions(options?: StreamOptions): StreamOptions {
  const base = options?.numPredict ?? defaultNumPredictForKind(options?.requestKind)
  return {
    ...options,
    lightweightCloud: true,
    broadRebuild: false,
    multiFile: false,
    numPredict: Math.min(base, 1024),
    isCloudRetry: true,
    requestKind:
      options?.requestKind === 'tool_loop' ? 'tool_loop' : 'general',
  }
}

/** Optional proactive cap before a large generation (high burst risk only). */
export function applyProactiveOutputCap(options?: StreamOptions): StreamOptions {
  if (estimateOutputBurstRisk(options) !== 'high') return options ?? {}
  const base = options?.numPredict ?? defaultNumPredictForKind(options?.requestKind)
  if (base <= 2048) return options ?? {}
  return {
    ...options,
    numPredict: 2048,
  }
}
