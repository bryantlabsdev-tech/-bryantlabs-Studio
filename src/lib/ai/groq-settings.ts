import type { AppSettings } from '@/types'

export const GROQ_API_BASE = 'https://api.groq.com/openai/v1/chat/completions'

export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile'
export const DEFAULT_GROQ_TEMPERATURE = 0.2

export const GROQ_SUGGESTED_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'mixtral-8x7b-32768',
  'gemma2-9b-it',
] as const

export function hasGroqApiKey(settings: AppSettings): boolean {
  return Boolean(settings.groqApiKey?.trim())
}

export function isGroqEnabled(settings: AppSettings): boolean {
  if (settings.cloudBoostDisabled) return false
  if (settings.aiProvider !== 'groq') return false
  return hasGroqApiKey(settings)
}

export function resolveGroqModel(settings: AppSettings, override?: string): string {
  const model = (override ?? settings.groqModel ?? DEFAULT_GROQ_MODEL).trim()
  return model || DEFAULT_GROQ_MODEL
}

export function resolveGroqModelList(settings: AppSettings): string[] {
  const current = resolveGroqModel(settings)
  const models: string[] = [...GROQ_SUGGESTED_MODELS]
  if (current && !models.includes(current)) {
    models.unshift(current)
  }
  return [...new Set(models)]
}

export function maskGroqApiKey(key: string): string {
  const k = key.trim()
  if (!k) return ''
  if (k.length <= 8) return '••••••••'
  return `${k.slice(0, 4)}${'•'.repeat(Math.min(12, k.length - 8))}${k.slice(-4)}`
}
