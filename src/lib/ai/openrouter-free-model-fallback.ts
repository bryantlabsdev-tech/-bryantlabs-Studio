import { OPENROUTER_FREE_MODELS } from '@/lib/ai/openrouter-settings'

/** User-requested fallback order (first = highest priority). */
export const OPENROUTER_FREE_MODEL_FALLBACK_ORDER = [
  ...OPENROUTER_FREE_MODELS,
] as const

export function isOpenRouterFreeModel(model: string): boolean {
  return model.trim().endsWith(':free')
}

/** Next free model in fallback order, or null if none left. */
export function getNextOpenRouterFreeModel(currentModel: string): string | null {
  const current = currentModel.trim()
  const idx = OPENROUTER_FREE_MODEL_FALLBACK_ORDER.findIndex((m) => m === current)
  if (idx < 0) {
    return OPENROUTER_FREE_MODEL_FALLBACK_ORDER[0] ?? null
  }
  return OPENROUTER_FREE_MODEL_FALLBACK_ORDER[idx + 1] ?? null
}

export function shortOpenRouterModelId(model: string): string {
  const parts = model.split('/')
  return parts[parts.length - 1] ?? model
}
