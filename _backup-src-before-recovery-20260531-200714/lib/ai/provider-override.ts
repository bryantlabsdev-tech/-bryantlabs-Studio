import type { AgentProviderOverride } from '@/types/agent-run'

const STORAGE_KEY = 'blai-agent-provider-override'
export const AGENT_PROVIDER_OVERRIDE_EVENT = 'bl-agent-provider-override'

export function subscribeAgentProviderOverride(onStoreChange: () => void): () => void {
  const handler = () => onStoreChange()
  window.addEventListener(AGENT_PROVIDER_OVERRIDE_EVENT, handler)
  window.addEventListener('storage', handler)
  return () => {
    window.removeEventListener(AGENT_PROVIDER_OVERRIDE_EVENT, handler)
    window.removeEventListener('storage', handler)
  }
}

export const PROVIDER_OVERRIDE_LABELS: Record<AgentProviderOverride, string> = {
  settings_default: 'Use Settings Default',
  auto: 'Auto',
  ollama_local: 'Ollama Local',
  gemini_cloud_boost: 'Gemini Cloud Boost',
  openrouter_cloud: 'OpenRouter',
  groq_cloud: 'Groq',
  anthropic_cloud: 'Anthropic Claude',
}

export function getAgentProviderOverride(): AgentProviderOverride {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (
      v === 'settings_default' ||
      v === 'auto' ||
      v === 'ollama_local' ||
      v === 'gemini_cloud_boost' ||
      v === 'openrouter_cloud' ||
      v === 'groq_cloud' ||
      v === 'anthropic_cloud'
    ) {
      return v
    }
  } catch {
    /* ignore */
  }
  return 'settings_default'
}

export function setAgentProviderOverride(v: AgentProviderOverride): void {
  try {
    localStorage.setItem(STORAGE_KEY, v)
    window.dispatchEvent(new Event(AGENT_PROVIDER_OVERRIDE_EVENT))
  } catch {
    /* ignore */
  }
}

function resolvedShort(
  resolved: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic' | undefined
): string {
  if (resolved === 'gemini') return 'GEMINI'
  if (resolved === 'openrouter') return 'OPENROUTER'
  if (resolved === 'groq') return 'GROQ'
  if (resolved === 'anthropic') return 'CLAUDE'
  if (resolved === 'ollama') return 'LOCAL'
  return 'LOCAL'
}

export function providerOverrideBadgeLabel(
  selected: AgentProviderOverride | undefined,
  resolved: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic' | undefined,
  resolvedModel?: string
): string {
  const sel = selected ?? 'settings_default'
  if (sel === 'ollama_local') return 'LOCAL'
  if (sel === 'gemini_cloud_boost') return 'GEMINI'
  if (sel === 'openrouter_cloud') return 'OPENROUTER'
  if (sel === 'groq_cloud') return 'GROQ'
  if (sel === 'anthropic_cloud') return 'CLAUDE'
  if (sel === 'auto') {
    return resolved
      ? `AUTO -> ${resolvedShort(resolved)}${resolvedModel ? ` · ${resolvedModel.split('/').pop()}` : ''}`
      : 'AUTO'
  }
  return resolved
    ? `SETTINGS -> ${resolvedShort(resolved)}${resolvedModel ? ` · ${resolvedModel.split('/').pop()}` : ''}`
    : 'SETTINGS DEFAULT'
}

const ACTIVE_PROVIDER_LABELS: Record<
  'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic',
  string
> = {
  ollama: 'Ollama',
  gemini: 'Gemini',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  anthropic: 'Claude',
}

/** Badge text from the provider actually running (not user preference alone). */
export function activeProviderStatusBadgeLabel(opts: {
  activeProvider?: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic'
  generating?: boolean
  resolvedModel?: string
  selectedOverride?: AgentProviderOverride
  fallbackResolved?: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic'
  providerLockEnabled?: boolean
}): string {
  const active = opts.activeProvider ?? opts.fallbackResolved
  if (active) {
    const name = ACTIVE_PROVIDER_LABELS[active]
    const phase = opts.generating ? 'generating' : 'running'
    const modelSuffix = opts.resolvedModel
      ? ` · ${opts.resolvedModel.split('/').pop()}`
      : ''
    const lockPrefix = opts.providerLockEnabled ? 'Locked · ' : ''
    if (active === 'ollama') {
      return `${lockPrefix}Ollama ${phase}${modelSuffix}`
    }
    return `${lockPrefix}${name} ${phase}${modelSuffix}`
  }
  return providerOverrideBadgeLabel(
    opts.selectedOverride,
    opts.fallbackResolved,
    opts.resolvedModel
  )
}
