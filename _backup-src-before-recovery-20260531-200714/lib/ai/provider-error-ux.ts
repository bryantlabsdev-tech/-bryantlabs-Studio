import type { CloudRateLimitProvider } from '@/lib/ai/cloud-rate-limit'
import { cloudProviderLabel } from '@/lib/ai/cloud-rate-limit'
import type { ProviderDiagnosticsState, ProviderErrorKind } from '@/lib/ai/provider-diagnostics'

/** Cloud provider id for the active run (ollama = local generation). */
export type RunResolvedProviderId = CloudRateLimitProvider | 'ollama' | undefined

export type ProviderRecoveryCategory =
  | 'rate_limited'
  | 'quota'
  | 'auth'
  | 'offline'
  | 'model'
  | 'network'
  | 'provider'
  | 'build'
  | 'parse'

export type ProviderRecoveryTone = 'calm' | 'neutral' | 'warn'

export interface ProviderRecoveryView {
  category: ProviderRecoveryCategory
  tone: ProviderRecoveryTone
  headline: string
  guidance: string[]
  statusLabel: string
}

export function friendlyProviderName(provider: CloudRateLimitProvider): string {
  if (provider === 'anthropic') return 'Claude'
  if (provider === 'gemini') return 'Gemini'
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'groq') return 'Groq'
  return cloudProviderLabel(provider)
}

export function errorKindToRecoveryCategory(
  kind: ProviderErrorKind
): ProviderRecoveryCategory {
  switch (kind) {
    case 'rate_limited':
      return 'rate_limited'
    case 'quota_exceeded':
    case 'no_credits':
      return 'quota'
    case 'invalid_key':
      return 'auth'
    case 'offline':
      return 'offline'
    case 'model_unavailable':
      return 'model'
    case 'network':
      return 'network'
    default:
      return 'provider'
  }
}

/** True when throttle/quota UI should reflect the provider that actually failed. */
export function providerDiagnosticsMatchResolvedProvider(
  diagnostics: Pick<ProviderDiagnosticsState, 'provider'>,
  resolvedProvider?: RunResolvedProviderId,
  activeProvider?: RunResolvedProviderId
): boolean {
  const effective = activeProvider ?? resolvedProvider
  if (!effective || effective === 'ollama') {
    return false
  }
  return diagnostics.provider === effective
}

export function buildProviderRecoveryView(
  diagnostics: Pick<
    ProviderDiagnosticsState,
    'provider' | 'lastErrorKind' | 'lastErrorMessage' | 'retryAfterSeconds'
  >
): ProviderRecoveryView {
  const name = friendlyProviderName(diagnostics.provider)
  const category = errorKindToRecoveryCategory(diagnostics.lastErrorKind)

  if (category === 'rate_limited') {
    return {
      category,
      tone: 'calm',
      headline: `${name} hit a temporary rate limit.`,
      guidance: [
        'Your progress is saved — this is not a build failure.',
        'This task may have produced output too quickly for the provider.',
        'You can continue, switch providers, or retry shortly.',
      ],
      statusLabel: `${name} rate limited`,
    }
  }

  if (category === 'quota') {
    return {
      category,
      tone: 'calm',
      headline: `${name} usage limit reached for now.`,
      guidance: [
        'Your run is paused with prior steps intact.',
        'Try a smaller retry, switch providers, or resume later when quota resets.',
      ],
      statusLabel: `${name} quota limited`,
    }
  }

  if (category === 'auth') {
    return {
      category,
      tone: 'warn',
      headline: `${name} API key needs attention.`,
      guidance: [
        'Check Settings → API key for this provider.',
        'Switch providers to keep working while you update credentials.',
      ],
      statusLabel: `${name} auth issue`,
    }
  }

  if (category === 'offline') {
    return {
      category,
      tone: 'warn',
      headline: `${name} appears offline.`,
      guidance: ['Verify network connectivity and provider status.', 'Try Local Ollama or another cloud provider.'],
      statusLabel: `${name} offline`,
    }
  }

  if (category === 'model') {
    return {
      category,
      tone: 'neutral',
      headline: `${name} model is unavailable.`,
      guidance: ['Pick another model in Settings or switch providers.', 'Your task state is preserved.'],
      statusLabel: `${name} model unavailable`,
    }
  }

  if (category === 'network') {
    return {
      category,
      tone: 'neutral',
      headline: `Network issue reaching ${name}.`,
      guidance: ['Retry when your connection is stable.', 'Switch providers if the problem continues.'],
      statusLabel: `${name} network issue`,
    }
  }

  return {
    category: 'provider',
    tone: 'neutral',
    headline: `${name} needs a quick adjustment.`,
    guidance: [
      diagnostics.lastErrorMessage || 'Provider returned an error.',
      'This is not a code build failure — update Settings or switch providers.',
    ],
    statusLabel: `${name} provider issue`,
  }
}

export function isSoftProviderThrottle(kind: ProviderErrorKind): boolean {
  return kind === 'rate_limited' || kind === 'quota_exceeded'
}

export function isProviderThrottleApprovalStep(stepId: string | undefined): boolean {
  return (
    stepId === 'cloud_rate_limit' ||
    stepId === 'gemini_rate_limit' ||
    stepId === 'provider_error'
  )
}
