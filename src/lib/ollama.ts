import type { AppSettings, AssistantMode } from '@/types'
import { DEFAULT_GROQ_MODEL } from '@/lib/ai/groq-settings'
import { DEFAULT_ANTHROPIC_MODEL } from '@/lib/ai/anthropic-settings'
import {
  DEFAULT_OPENROUTER_MODEL,
  migrateOpenRouterModelId,
} from '@/lib/ai/openrouter-settings'
import { LOCAL_OLLAMA_URL } from '@/config/local-first'
import { normalizeOllamaUrl, resolveLocalOllamaUrl } from '@/lib/ollama-url'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import { resolveModelForTier } from '@/lib/performance/tier'

export { normalizeOllamaUrl, resolveLocalOllamaUrl } from '@/lib/ollama-url'

export const OLLAMA_BASE_URL = LOCAL_OLLAMA_URL
export const DEFAULT_CODING_MODEL = 'qwen2.5-coder:3b'
export const DEFAULT_GENERAL_MODEL = 'llama3.2:3b'

/** Lightweight 3B models — tuned for M1 8GB RAM */
export const RECOMMENDED_MODELS = [DEFAULT_CODING_MODEL, DEFAULT_GENERAL_MODEL] as const

/** Modes that benefit from the coding-focused model */
export const CODING_MODES: AssistantMode[] = [
  'ask-repo',
  'debug-error',
  'build-feature',
  'cursor-prompt',
  'supabase-sql',
  'refactor',
  'security',
]

export const OLLAMA_OFFLINE_MESSAGE =
  'Ollama is not running. Open Terminal and run: ollama serve'

/** Low temperature for repo Q&A — reduces hallucination */
export const ASK_REPO_TEMPERATURE = 0.2

/** Even lower for patch JSON generation */
export const AGENT_PATCH_TEMPERATURE = 0.1

export function resolveTemperatureForMode(
  settings: AppSettings,
  mode?: AssistantMode,
  override?: number
): number {
  if (override !== undefined) return override
  const tier = getActiveTierConfig()
  if (mode === 'ask-repo') {
    return Math.min(tier.temperatureGeneral, ASK_REPO_TEMPERATURE)
  }
  if (mode && isCodingMode(mode)) {
    return Math.min(settings.temperature, tier.temperatureCoding)
  }
  return Math.min(settings.temperature, tier.temperatureGeneral)
}

export interface OllamaModel {
  name: string
}

export async function checkOllamaConnection(
  baseUrl: string = OLLAMA_BASE_URL,
  externalSignal?: AbortSignal
): Promise<boolean> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 4000)

  if (externalSignal) {
    externalSignal.addEventListener('abort', () => controller.abort(), { once: true })
  }

  try {
    const res = await fetch(`${normalizeOllamaUrl(baseUrl)}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

export async function listOllamaModels(
  baseUrl: string = OLLAMA_BASE_URL
): Promise<string[]> {
  const res = await fetch(`${normalizeOllamaUrl(baseUrl)}/api/tags`)
  if (!res.ok) throw new Error('Failed to list Ollama models')
  const data = (await res.json()) as { models?: OllamaModel[] }
  return (data.models ?? []).map((m) => m.name).sort()
}

export function isCodingMode(mode: AssistantMode): boolean {
  return CODING_MODES.includes(mode)
}

/** Pick best available model: coding vs general, respecting installed list */
export function resolveModelForMode(
  settings: AppSettings,
  mode: AssistantMode,
  installed: string[]
): string {
  const tier = getActiveTierConfig()
  return resolveModelForTier(settings, tier.tier, installed, isCodingMode(mode))
}

export function migrateLegacySettings(
  raw: Record<string, unknown> | undefined
): AppSettings {
  const r = raw ?? {}
  const oldModel = typeof r.model === 'string' ? r.model : ''
  const isLegacyCloud =
    oldModel.startsWith('gpt-') ||
    oldModel.startsWith('o1') ||
    oldModel.startsWith('o3') ||
    oldModel === ''

  return {
    id: 'settings',
    model: isLegacyCloud ? DEFAULT_CODING_MODEL : oldModel,
    codingModel:
      typeof r.codingModel === 'string' ? r.codingModel : DEFAULT_CODING_MODEL,
    generalModel:
      typeof r.generalModel === 'string' ? r.generalModel : DEFAULT_GENERAL_MODEL,
    temperature:
      typeof r.temperature === 'number'
        ? Math.min(2, Math.max(0, r.temperature))
        : 0.35,
    ollamaBaseUrl:
      typeof r.ollamaBaseUrl === 'string'
        ? resolveLocalOllamaUrl(r.ollamaBaseUrl)
        : OLLAMA_BASE_URL,
    offlineMode: r.offlineMode === true,
    systemTools:
      r.systemTools && typeof r.systemTools === 'object'
        ? (r.systemTools as AppSettings['systemTools'])
        : undefined,
    aiProvider:
      r.aiProvider === 'gemini_boost' ||
      r.aiProvider === 'openrouter' ||
      r.aiProvider === 'groq' ||
      r.aiProvider === 'anthropic' ||
      r.aiProvider === 'ollama'
        ? r.aiProvider
        : 'ollama',
    geminiApiKey: typeof r.geminiApiKey === 'string' ? r.geminiApiKey : '',
    geminiModel:
      typeof r.geminiModel === 'string' && r.geminiModel.trim()
        ? r.geminiModel.trim()
        : 'gemini-2.5-flash',
    geminiTemperature:
      typeof r.geminiTemperature === 'number'
        ? Math.min(2, Math.max(0, r.geminiTemperature))
        : 0.2,
    cloudBoostDisabled: r.cloudBoostDisabled === true,
    cloudContextConsentAt:
      typeof r.cloudContextConsentAt === 'number' ? r.cloudContextConsentAt : null,
    openrouterApiKey:
      typeof r.openrouterApiKey === 'string' ? r.openrouterApiKey : '',
    openrouterModel:
      typeof r.openrouterModel === 'string' && r.openrouterModel.trim()
        ? migrateOpenRouterModelId(r.openrouterModel)
        : DEFAULT_OPENROUTER_MODEL,
    openrouterTemperature:
      typeof r.openrouterTemperature === 'number'
        ? Math.min(2, Math.max(0, r.openrouterTemperature))
        : 0.2,
    openrouterFreeModelsOnly: r.openrouterFreeModelsOnly !== false,
    groqApiKey: typeof r.groqApiKey === 'string' ? r.groqApiKey : '',
    groqModel:
      typeof r.groqModel === 'string' && r.groqModel.trim()
        ? r.groqModel.trim()
        : DEFAULT_GROQ_MODEL,
    groqTemperature:
      typeof r.groqTemperature === 'number'
        ? Math.min(2, Math.max(0, r.groqTemperature))
        : 0.2,
    anthropicApiKey: typeof r.anthropicApiKey === 'string' ? r.anthropicApiKey : '',
    anthropicModel:
      typeof r.anthropicModel === 'string' && r.anthropicModel.trim()
        ? r.anthropicModel.trim()
        : DEFAULT_ANTHROPIC_MODEL,
    anthropicCustomModelId:
      typeof r.anthropicCustomModelId === 'string' ? r.anthropicCustomModelId.trim() : '',
    anthropicTemperature:
      typeof r.anthropicTemperature === 'number'
        ? Math.min(2, Math.max(0, r.anthropicTemperature))
        : 0.2,
    anthropicAutoFallbackModel: r.anthropicAutoFallbackModel !== false,
    providerLockEnabled: r.providerLockEnabled === true,
  }
}
