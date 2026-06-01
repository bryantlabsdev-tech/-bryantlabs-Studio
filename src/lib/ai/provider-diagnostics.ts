import { AIError } from '@/lib/ai/errors'
import type { CloudRateLimitProvider } from '@/lib/ai/cloud-rate-limit'

export type ProviderErrorKind =
  | 'rate_limited'
  | 'model_unavailable'
  | 'invalid_key'
  | 'no_credits'
  | 'quota_exceeded'
  | 'provider_unavailable'
  | 'network'
  | 'offline'

export function providerErrorKindLabel(kind: ProviderErrorKind): string {
  switch (kind) {
    case 'rate_limited':
      return 'Rate limited'
    case 'model_unavailable':
      return 'Model unavailable'
    case 'invalid_key':
      return 'Invalid API key'
    case 'no_credits':
      return 'No credits'
    case 'quota_exceeded':
      return 'Quota exceeded'
    case 'provider_unavailable':
      return 'Provider unavailable'
    case 'network':
      return 'Network error'
    case 'offline':
      return 'Provider offline'
    default:
      return 'Provider error'
  }
}

function cloudProviderFromErrorCode(code: AIError['code']): CloudRateLimitProvider {
  if (code.startsWith('GROQ')) return 'groq'
  if (code.startsWith('OPENROUTER')) return 'openrouter'
  if (code.startsWith('ANTHROPIC')) return 'anthropic'
  return 'gemini'
}

export function classifyProviderError(err: unknown): {
  kind: ProviderErrorKind
  message: string
  provider: CloudRateLimitProvider
} | null {
  if (!(err instanceof AIError)) return null

  const provider = cloudProviderFromErrorCode(err.code)

  switch (err.code) {
    case 'GEMINI_RATE_LIMIT':
    case 'OPENROUTER_RATE_LIMIT':
    case 'GROQ_RATE_LIMIT':
    case 'ANTHROPIC_RATE_LIMIT':
      return { kind: 'rate_limited', message: err.message, provider }
    case 'OPENROUTER_MODEL_UNAVAILABLE':
    case 'GROQ_MODEL_UNAVAILABLE':
    case 'ANTHROPIC_MODEL_UNAVAILABLE':
      return { kind: 'model_unavailable', message: err.message, provider }
    case 'OPENROUTER_INVALID_KEY':
    case 'GROQ_INVALID_KEY':
    case 'ANTHROPIC_INVALID_KEY':
      return { kind: 'invalid_key', message: err.message, provider }
    case 'OPENROUTER_NO_CREDITS':
      return { kind: 'no_credits', message: err.message, provider }
    case 'GROQ_QUOTA_EXCEEDED':
    case 'ANTHROPIC_QUOTA_EXCEEDED':
      return { kind: 'quota_exceeded', message: err.message, provider }
    case 'OPENROUTER_UNAVAILABLE':
    case 'GROQ_UNAVAILABLE':
    case 'ANTHROPIC_UNAVAILABLE':
      return { kind: 'provider_unavailable', message: err.message, provider }
    case 'OPENROUTER_OFFLINE':
    case 'GROQ_OFFLINE':
    case 'ANTHROPIC_OFFLINE':
    case 'GEMINI_OFFLINE':
      return { kind: 'offline', message: err.message, provider }
    case 'NETWORK':
      return { kind: 'network', message: err.message, provider }
    default:
      return null
  }
}

export function isProviderThrottleError(err: unknown): boolean {
  const c = classifyProviderError(err)
  if (!c) return false
  return (
    c.kind === 'rate_limited' ||
    c.kind === 'invalid_key' ||
    c.kind === 'no_credits' ||
    c.kind === 'quota_exceeded' ||
    c.kind === 'provider_unavailable' ||
    c.kind === 'offline' ||
    c.kind === 'network'
  )
}

export interface ProviderDiagnosticsState {
  provider: CloudRateLimitProvider
  model: string
  requestStartedAt: number
  retryCount: number
  backoffAttempt: number
  lastErrorKind: ProviderErrorKind
  lastErrorMessage: string
  retryAt: number
  retryAfterSeconds: number
  suggestFreeModelSwitch: boolean
  nextFreeModelId: string | null
  isFreeModel: boolean
  /** Last successful or attempted request duration (ms), when known */
  lastResponseTimeMs?: number
}
