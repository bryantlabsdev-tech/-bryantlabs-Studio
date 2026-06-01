import type { AppSettings, AIProviderPreference } from '@/types'
import type { AgentProviderOverride } from '@/types/agent-run'
import { checkOllamaConnection } from '@/lib/ollama'
import { resolveProviderForRequest } from '@/lib/ai/router'
import { hasGeminiApiKey } from '@/lib/ai/settings'
import { hasOpenRouterApiKey } from '@/lib/ai/openrouter-settings'
import { hasGroqApiKey } from '@/lib/ai/groq-settings'
import { hasAnthropicApiKey } from '@/lib/ai/anthropic-settings'
import { getAgentProviderOverride } from '@/lib/ai/provider-override'

/** Resolved provider used for status display and health checks. */
export type EffectiveAiProviderId =
  | 'ollama'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'anthropic'

export type ProviderHealthState =
  | 'checking'
  | 'online'
  | 'offline'
  | 'selected'
  | 'rate_limited'
  | 'auth_issue'

export const PROVIDER_DISPLAY_NAMES: Record<EffectiveAiProviderId, string> = {
  ollama: 'Ollama',
  gemini: 'Gemini',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  anthropic: 'Claude',
}

export function preferenceToProviderId(
  pref: AIProviderPreference | undefined
): EffectiveAiProviderId {
  switch (pref) {
    case 'gemini_boost':
      return 'gemini'
    case 'openrouter':
      return 'openrouter'
    case 'groq':
      return 'groq'
    case 'anthropic':
      return 'anthropic'
    default:
      return 'ollama'
  }
}

export function overrideToProviderId(
  override: AgentProviderOverride
): EffectiveAiProviderId | null {
  switch (override) {
    case 'ollama_local':
      return 'ollama'
    case 'gemini_cloud_boost':
      return 'gemini'
    case 'openrouter_cloud':
      return 'openrouter'
    case 'groq_cloud':
      return 'groq'
    case 'anthropic_cloud':
      return 'anthropic'
  }
  return null
}

/**
 * Which provider the UI should show — agent bar override wins when explicit;
 * Auto uses router preview for lightweight requests; Settings Default uses saved preference.
 */
export function resolveEffectiveAiProvider(
  settings: AppSettings,
  agentOverride?: AgentProviderOverride
): EffectiveAiProviderId {
  const override = agentOverride ?? getAgentProviderOverride()
  const forced = overrideToProviderId(override)
  if (forced) return forced

  if (override === 'auto') {
    const { resolution } = resolveProviderForRequest(settings, {
      requestKind: 'general',
      useAutoRouting: true,
    })
    return resolution.providerId
  }

  return preferenceToProviderId(settings.aiProvider)
}

export function isCloudProviderConfigured(
  settings: AppSettings,
  providerId: EffectiveAiProviderId
): boolean {
  if (providerId === 'ollama') return true
  if (settings.cloudBoostDisabled) return false

  switch (providerId) {
    case 'gemini':
      return hasGeminiApiKey(settings)
    case 'openrouter':
      return hasOpenRouterApiKey(settings)
    case 'groq':
      return hasGroqApiKey(settings)
    case 'anthropic':
      return hasAnthropicApiKey(settings)
    default:
      return false
  }
}

export async function checkProviderHealth(
  settings: AppSettings,
  providerId: EffectiveAiProviderId,
  signal?: AbortSignal
): Promise<ProviderHealthState> {
  if (providerId === 'ollama') {
    const ok = await checkOllamaConnection(settings.ollamaBaseUrl, signal)
    return ok ? 'online' : 'offline'
  }

  if (!isCloudProviderConfigured(settings, providerId)) {
    return 'offline'
  }

  return 'online'
}

export function formatProviderStatusText(
  displayName: string,
  state: ProviderHealthState
): string {
  switch (state) {
    case 'checking':
      return `${displayName} …`
    case 'online':
      return `${displayName} online`
    case 'offline':
      return `${displayName} offline`
    case 'selected':
      return `${displayName} selected`
    case 'rate_limited':
      return `${displayName} rate limited`
    case 'auth_issue':
      return `${displayName} auth issue`
  }
}
