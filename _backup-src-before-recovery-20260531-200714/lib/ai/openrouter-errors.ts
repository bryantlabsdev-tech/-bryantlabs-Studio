import { AIError } from '@/lib/ai/errors'

export const OPENROUTER_MODEL_UNAVAILABLE_MESSAGE =
  'Model unavailable — choose another OpenRouter model'

export const OPENROUTER_MODEL_ID_NOTE =
  'Free model IDs change often. Copy the exact model ID from OpenRouter Models.'

export function isOpenRouterNoEndpointsMessage(message: string): boolean {
  return /no endpoints found/i.test(message)
}

export function isOpenRouterModelUnavailableError(err: unknown): boolean {
  if (err instanceof OpenRouterModelUnavailableError) return true
  return err instanceof AIError && err.code === 'OPENROUTER_MODEL_UNAVAILABLE'
}

/** Run paused for model pick — not a build or task failure. */
export class OpenRouterModelUnavailableError extends Error {
  constructor(message = OPENROUTER_MODEL_UNAVAILABLE_MESSAGE) {
    super(message)
    this.name = 'OpenRouterModelUnavailableError'
  }
}

export function throwOpenRouterModelUnavailable(detail?: string): never {
  if (detail && !isOpenRouterNoEndpointsMessage(detail)) {
    throw new AIError(detail, 'OPENROUTER_MODEL_UNAVAILABLE')
  }
  throw new OpenRouterModelUnavailableError()
}
