import type { AppSettings, AIProviderPreference } from '@/types'
import type { AgentProviderOverride } from '@/types/agent-run'
import type { AIProviderId } from '@/lib/ai/types'
import { isForceLocalGeneration } from '@/lib/agent/greenfield-run-policy'
import {
  hasAnthropicApiKey,
  resolveAnthropicModel,
} from '@/lib/ai/anthropic-settings'
import { hasGeminiApiKey } from '@/lib/ai/settings'
import { hasGroqApiKey } from '@/lib/ai/groq-settings'
import { hasOpenRouterApiKey } from '@/lib/ai/openrouter-settings'
import { isProviderLockEnabled } from '@/lib/agent/provider-lock'
import { getAgentProviderOverride } from '@/lib/ai/provider-override'
import { overrideToProviderId, preferenceToProviderId } from '@/lib/ai/provider-status'
import { resolveProviderForRequest } from '@/lib/ai/router'
import { useAgentRunStore } from '@/store/useAgentRunStore'

export type AnthropicUnavailableReason =
  | 'anthropic_not_configured'
  | 'anthropic_key_missing'
  | 'anthropic_provider_disabled'
  | 'anthropic_model_missing'

const CLOUD_PROVIDER_DEFAULT_ORDER: readonly AIProviderId[] = [
  'gemini',
  'anthropic',
  'groq',
  'openrouter',
]

const PREFERENCE_LABELS: Record<AIProviderPreference, string> = {
  ollama: 'Local Ollama',
  gemini_boost: 'Gemini',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  anthropic: 'Anthropic Claude',
}

/** Map UI / settings strings to canonical provider ids. */
export function normalizeProviderSelectionInput(raw: string | undefined): AIProviderId | null {
  if (!raw?.trim()) return null
  const v = raw.trim().toLowerCase().replace(/\s+/g, '_')
  if (v === 'anthropic' || v === 'claude' || v === 'anthropic_claude') return 'anthropic'
  if (v === 'gemini' || v === 'gemini_boost' || v === 'gemini_cloud_boost') return 'gemini'
  if (v === 'groq' || v === 'groq_cloud') return 'groq'
  if (v === 'openrouter' || v === 'openrouter_cloud') return 'openrouter'
  if (v === 'ollama' || v === 'ollama_local' || v === 'local') return 'ollama'
  return null
}

function resolveActiveProviderOverride(
  agentOverride?: AgentProviderOverride
): AgentProviderOverride {
  if (agentOverride) return agentOverride
  const runOverride = useAgentRunStore.getState().activeRun?.selectedProviderOverride
  if (runOverride && runOverride !== 'settings_default') return runOverride
  return getAgentProviderOverride()
}

export function resolvePreferredCloudProviderId(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): AIProviderId | null {
  const override = resolveActiveProviderOverride(opts?.agentOverride)
  const fromOverride = overrideToProviderId(override)
  if (fromOverride && fromOverride !== 'ollama') return fromOverride

  if (override === 'auto') {
    const { resolution } = resolveProviderForRequest(settings, {
      requestKind: 'general',
      useAutoRouting: true,
    })
    if (resolution.providerId !== 'ollama') return resolution.providerId
  }

  const fromPreference = preferenceToProviderId(settings.aiProvider)
  return fromPreference === 'ollama' ? null : fromPreference
}

export function resolveSelectedProviderDisplay(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): { raw: string; normalized: AIProviderId | 'none' } {
  const override = resolveActiveProviderOverride(opts?.agentOverride)
  switch (override) {
    case 'anthropic_cloud':
      return { raw: 'Claude', normalized: 'anthropic' }
    case 'gemini_cloud_boost':
      return { raw: 'Gemini', normalized: 'gemini' }
    case 'openrouter_cloud':
      return { raw: 'OpenRouter', normalized: 'openrouter' }
    case 'groq_cloud':
      return { raw: 'Groq', normalized: 'groq' }
    case 'ollama_local':
      return { raw: 'Ollama', normalized: 'ollama' }
    default:
      break
  }

  const pref = settings.aiProvider ?? 'ollama'
  const fromPref = preferenceToProviderId(pref)
  const label = PREFERENCE_LABELS[pref] ?? pref
  const normalizedFromLabel = normalizeProviderSelectionInput(label)
  return {
    raw: label,
    normalized: normalizedFromLabel ?? (fromPref === 'ollama' ? 'none' : fromPref),
  }
}

export function getAnthropicCloudExclusionReason(
  settings: AppSettings
): AnthropicUnavailableReason | null {
  if (
    settings.offlineMode ||
    settings.cloudBoostDisabled ||
    isForceLocalGeneration(settings)
  ) {
    return 'anthropic_provider_disabled'
  }
  if (!hasAnthropicApiKey(settings)) {
    return settings.aiProvider === 'anthropic'
      ? 'anthropic_not_configured'
      : 'anthropic_key_missing'
  }
  const explicitModel =
    settings.anthropicCustomModelId?.trim() || settings.anthropicModel?.trim() || ''
  if (!explicitModel) return 'anthropic_model_missing'
  if (!resolveAnthropicModel(settings).trim()) return 'anthropic_model_missing'
  return null
}

/** All cloud providers with API keys configured (not gated on settings.aiProvider). */
export function listConfiguredCloudProviderIds(settings: AppSettings): AIProviderId[] {
  if (
    settings.offlineMode ||
    settings.cloudBoostDisabled ||
    isForceLocalGeneration(settings)
  ) {
    return []
  }
  const ids: AIProviderId[] = []
  if (hasGeminiApiKey(settings)) ids.push('gemini')
  if (hasAnthropicApiKey(settings)) ids.push('anthropic')
  if (hasGroqApiKey(settings)) ids.push('groq')
  if (hasOpenRouterApiKey(settings)) ids.push('openrouter')
  return CLOUD_PROVIDER_DEFAULT_ORDER.filter((id) => ids.includes(id))
}

function orderCloudProvidersWithPreferred(
  providers: AIProviderId[],
  preferred: AIProviderId | null
): AIProviderId[] {
  if (!preferred || !providers.includes(preferred)) return providers
  return [preferred, ...providers.filter((p) => p !== preferred)]
}

export interface CloudProviderListResult {
  providers: AIProviderId[]
  selectedProviderRaw: string
  selectedProviderNormalized: AIProviderId | 'none'
  preferredProvider: AIProviderId | null
  anthropicUnavailableReason?: AnthropicUnavailableReason
}

export function resolveCloudProviderList(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): CloudProviderListResult {
  const selection = resolveSelectedProviderDisplay(settings, opts)
  const preferred = resolvePreferredCloudProviderId(settings, opts)
  const configured = listConfiguredCloudProviderIds(settings)
  let providers = orderCloudProvidersWithPreferred(configured, preferred)

  if (isProviderLockEnabled(settings)) {
    providers =
      preferred && preferred !== 'ollama' ? [preferred] : []
  }

  let anthropicUnavailableReason: AnthropicUnavailableReason | undefined
  const wantsAnthropic =
    preferred === 'anthropic' ||
    selection.normalized === 'anthropic' ||
    settings.aiProvider === 'anthropic'
  if (wantsAnthropic && !providers.includes('anthropic')) {
    anthropicUnavailableReason = getAnthropicCloudExclusionReason(settings) ?? undefined
  }

  return {
    providers,
    selectedProviderRaw: selection.raw,
    selectedProviderNormalized: selection.normalized,
    preferredProvider: preferred,
    anthropicUnavailableReason,
  }
}

export function formatCloudProviderSelectionLogLines(
  result: CloudProviderListResult
): string[] {
  const lines = [
    `selectedProviderRaw=${result.selectedProviderRaw}`,
    `selectedProviderNormalized=${result.selectedProviderNormalized}`,
    `cloudProviders=${result.providers.join(',') || 'none'}`,
  ]
  if (result.anthropicUnavailableReason) {
    lines.push(`anthropicUnavailable=${result.anthropicUnavailableReason}`)
  }
  return lines
}
