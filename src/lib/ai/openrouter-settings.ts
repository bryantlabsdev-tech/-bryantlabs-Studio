import type { AppSettings } from '@/types'

export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1/chat/completions'

export const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4-flash:free'
export const DEFAULT_OPENROUTER_TEMPERATURE = 0.2

export const OPENROUTER_FREE_MODELS = [
  'deepseek/deepseek-v4-flash:free',
  'qwen/qwen3-32b:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemma-3-27b-it:free',
] as const

const LEGACY_OPENROUTER_DEFAULT = 'deepseek/deepseek-chat-v3-0324:free'

/** Migrate stored settings when OpenRouter retires a default model id. */
export function migrateOpenRouterModelId(model: string | undefined): string {
  const trimmed = model?.trim() ?? ''
  if (!trimmed || trimmed === LEGACY_OPENROUTER_DEFAULT) {
    return DEFAULT_OPENROUTER_MODEL
  }
  return trimmed
}

export function hasOpenRouterApiKey(settings: AppSettings): boolean {
  return Boolean(settings.openrouterApiKey?.trim())
}

export function isOpenRouterEnabled(settings: AppSettings): boolean {
  if (settings.cloudBoostDisabled) return false
  if (settings.aiProvider !== 'openrouter') return false
  return hasOpenRouterApiKey(settings)
}

export function resolveOpenRouterModelList(settings: AppSettings): string[] {
  const freeOnly = settings.openrouterFreeModelsOnly ?? false
  const models = freeOnly
    ? [...OPENROUTER_FREE_MODELS]
    : [...OPENROUTER_FREE_MODELS, settings.openrouterModel ?? DEFAULT_OPENROUTER_MODEL]
  const current = (settings.openrouterModel ?? DEFAULT_OPENROUTER_MODEL).trim()
  if (current && !models.includes(current)) {
    models.unshift(current)
  }
  return [...new Set(models.filter(Boolean))]
}

export function resolveOpenRouterModel(settings: AppSettings, override?: string): string {
  const model = (override ?? settings.openrouterModel ?? DEFAULT_OPENROUTER_MODEL).trim()
  if (!model) return DEFAULT_OPENROUTER_MODEL
  if (settings.openrouterFreeModelsOnly && !model.endsWith(':free')) {
    const freeMatch = OPENROUTER_FREE_MODELS.find((m) => m.startsWith(model.split(':')[0] ?? ''))
    return freeMatch ?? DEFAULT_OPENROUTER_MODEL
  }
  return model
}

export function maskOpenRouterApiKey(key: string): string {
  const k = key.trim()
  if (!k) return ''
  if (k.length <= 8) return '••••••••'
  return `${k.slice(0, 4)}${'•'.repeat(Math.min(12, k.length - 8))}${k.slice(-4)}`
}
