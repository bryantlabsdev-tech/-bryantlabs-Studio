import type { AppSettings } from '@/types'

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
export const DEFAULT_GEMINI_TEMPERATURE = 0.2

export function hasGeminiApiKey(settings: AppSettings): boolean {
  return Boolean(settings.geminiApiKey?.trim())
}

export function isCloudBoostEnabled(settings: AppSettings): boolean {
  if (settings.cloudBoostDisabled) return false
  if (settings.aiProvider !== 'gemini_boost') return false
  return hasGeminiApiKey(settings)
}

export function maskGeminiApiKey(key: string): string {
  const k = key.trim()
  if (!k) return ''
  if (k.length <= 8) return '••••••••'
  return `${k.slice(0, 4)}${'•'.repeat(Math.min(12, k.length - 8))}${k.slice(-4)}`
}

/** Strip secrets from settings for export / logs */
export function redactSettingsForExport(settings: AppSettings): AppSettings {
  const geminiKey = settings.geminiApiKey?.trim()
  const openrouterKey = settings.openrouterApiKey?.trim()
  const groqKey = settings.groqApiKey?.trim()
  const anthropicKey = settings.anthropicApiKey?.trim()
  return {
    ...settings,
    geminiApiKey: geminiKey ? '[REDACTED]' : '',
    openrouterApiKey: openrouterKey ? '[REDACTED]' : '',
    groqApiKey: groqKey ? '[REDACTED]' : '',
    anthropicApiKey: anthropicKey ? '[REDACTED]' : '',
  }
}

export function sanitizeSettingsForLog(settings: AppSettings): Record<string, unknown> {
  return {
    aiProvider: settings.aiProvider,
    cloudBoostDisabled: settings.cloudBoostDisabled,
    geminiModel: settings.geminiModel,
    hasGeminiKey: hasGeminiApiKey(settings),
    openrouterModel: settings.openrouterModel,
    hasOpenRouterKey: Boolean(settings.openrouterApiKey?.trim()),
    groqModel: settings.groqModel,
    hasGroqKey: Boolean(settings.groqApiKey?.trim()),
    anthropicModel: settings.anthropicModel,
    anthropicCustomModelId: settings.anthropicCustomModelId,
    hasAnthropicKey: Boolean(settings.anthropicApiKey?.trim()),
    ollamaBaseUrl: settings.ollamaBaseUrl,
  }
}
