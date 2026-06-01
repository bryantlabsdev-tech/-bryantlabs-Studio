import { AIError } from '@/lib/ai/errors'
import type { AIProviderId } from '@/lib/ai/types'

const RATE_LIMIT_SIGNALS = [
  'resource_exhausted',
  'quota',
  'rate limit',
  'rate-limit',
  'ratelimit',
  'too many requests',
  'high demand',
  'overloaded',
  'capacity',
  'exceeded your current quota',
  'rate-limited',
  'tokens per minute',
  'token per minute',
  'tokens/min',
  'tpm',
  'output tokens per',
  'request too large',
  'too much output',
  'throttl',
] as const

export const DEFAULT_CLOUD_RATE_LIMIT_RETRY_SECONDS = 30

/** Whether an HTTP status + message indicates cloud quota / rate limiting. */
export function isCloudRateLimitResponse(status: number, message: string): boolean {
  const lower = message.toLowerCase()
  if (status === 429) return true
  if (status === 503 && RATE_LIMIT_SIGNALS.some((s) => lower.includes(s))) return true
  return RATE_LIMIT_SIGNALS.some((s) => lower.includes(s))
}

/** Parse Retry-After header (seconds or HTTP-date). */
export function parseRetryAfterHeader(value: string | null): number | undefined {
  if (!value?.trim()) return undefined
  const trimmed = value.trim()
  const asNum = Number(trimmed)
  if (Number.isFinite(asNum) && asNum >= 0) return Math.ceil(asNum)
  const asDate = Date.parse(trimmed)
  if (!Number.isNaN(asDate)) {
    return Math.max(0, Math.ceil((asDate - Date.now()) / 1000))
  }
  return undefined
}

/** Extract retry delay from provider error text when present. */
export function parseRetryDelayFromMessage(message: string): number | undefined {
  const lower = message.toLowerCase()
  const retryIn = lower.match(
    /retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds)?/
  )
  if (retryIn) {
    return Math.max(1, Math.ceil(Number(retryIn[1])))
  }
  const retryAfter = lower.match(
    /retry after\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds)?/
  )
  if (retryAfter) {
    return Math.max(1, Math.ceil(Number(retryAfter[1])))
  }
  return undefined
}

export function resolveCloudRetrySeconds(
  message: string,
  retryAfterHeader?: string | null
): number {
  return (
    parseRetryAfterHeader(retryAfterHeader ?? null) ??
    parseRetryDelayFromMessage(message) ??
    DEFAULT_CLOUD_RATE_LIMIT_RETRY_SECONDS
  )
}

export type CloudRateLimitProvider = Extract<
  AIProviderId,
  'gemini' | 'openrouter' | 'groq' | 'anthropic'
>

const RATE_LIMIT_CODES = new Set<AIError['code']>([
  'GEMINI_RATE_LIMIT',
  'OPENROUTER_RATE_LIMIT',
  'GROQ_RATE_LIMIT',
  'ANTHROPIC_RATE_LIMIT',
])

export function isCloudRateLimitError(err: unknown): err is AIError {
  return err instanceof AIError && RATE_LIMIT_CODES.has(err.code)
}

/** @deprecated Use isCloudRateLimitError */
export function isGeminiRateLimitError(err: unknown): err is AIError {
  return err instanceof AIError && err.code === 'GEMINI_RATE_LIMIT'
}

export function cloudRateLimitProviderFromError(err: AIError): CloudRateLimitProvider {
  if (err.code === 'OPENROUTER_RATE_LIMIT') return 'openrouter'
  if (err.code === 'GROQ_RATE_LIMIT') return 'groq'
  if (err.code === 'ANTHROPIC_RATE_LIMIT') return 'anthropic'
  return 'gemini'
}

export function cloudProviderLabel(provider: CloudRateLimitProvider): string {
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'groq') return 'Groq'
  if (provider === 'anthropic') return 'Anthropic Claude'
  return 'Gemini'
}

export function throwCloudRateLimitError(
  provider: CloudRateLimitProvider,
  message: string,
  retryAfterSeconds: number
): never {
  const code =
    provider === 'openrouter'
      ? 'OPENROUTER_RATE_LIMIT'
      : provider === 'groq'
        ? 'GROQ_RATE_LIMIT'
        : provider === 'anthropic'
          ? 'ANTHROPIC_RATE_LIMIT'
        : 'GEMINI_RATE_LIMIT'
  throw new AIError(message, code, retryAfterSeconds)
}

/** @deprecated Use throwCloudRateLimitError */
export function throwGeminiRateLimitError(message: string, retryAfterSeconds: number): never {
  throwCloudRateLimitError('gemini', message, retryAfterSeconds)
}

/** @deprecated Use isCloudRateLimitResponse */
export const isGeminiRateLimitResponse = isCloudRateLimitResponse

/** @deprecated Use resolveCloudRetrySeconds */
export const resolveGeminiRetrySeconds = resolveCloudRetrySeconds
