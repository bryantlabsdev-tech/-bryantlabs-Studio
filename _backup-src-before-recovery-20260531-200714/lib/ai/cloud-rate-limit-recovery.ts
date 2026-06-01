import type { ProviderDiagnosticsState } from '@/lib/ai/provider-diagnostics'

export type CloudRateLimitChoice =
  | 'retry'
  | 'retry_reduced'
  | 'retry_lightweight'
  | 'ollama'
  | 'save_later'
  | 'try_free_model'

export type CloudRateLimitContext = Omit<
  ProviderDiagnosticsState,
  'retryAt' | 'lastErrorKind'
> & {
  lastErrorKind: ProviderDiagnosticsState['lastErrorKind']
}

export type CloudRateLimitHandler = (
  ctx: CloudRateLimitContext
) => Promise<CloudRateLimitChoice>

let handler: CloudRateLimitHandler | null = null

export function setCloudRateLimitHandler(next: CloudRateLimitHandler | null): void {
  handler = next
}

export async function waitForCloudRateLimitRecovery(
  ctx: CloudRateLimitContext
): Promise<CloudRateLimitChoice> {
  if (handler) return handler(ctx)
  await new Promise((r) => setTimeout(r, ctx.retryAfterSeconds * 1000))
  return 'retry'
}

/** @deprecated Use setCloudRateLimitHandler with CloudRateLimitContext */
export function setGeminiRateLimitHandler(
  next: ((retryAfterSeconds: number) => Promise<CloudRateLimitChoice>) | null
): void {
  if (!next) {
    setCloudRateLimitHandler(null)
    return
  }
  setCloudRateLimitHandler((ctx) => next(ctx.retryAfterSeconds))
}

/** @deprecated Use waitForCloudRateLimitRecovery */
export async function waitForGeminiRateLimitRecovery(
  retryAfterSeconds: number
): Promise<CloudRateLimitChoice> {
  return waitForCloudRateLimitRecovery({
    provider: 'gemini',
    model: '',
    requestStartedAt: Date.now(),
    retryCount: 1,
    backoffAttempt: 0,
    lastErrorKind: 'rate_limited',
    lastErrorMessage: 'Rate limited',
    retryAfterSeconds,
    suggestFreeModelSwitch: false,
    nextFreeModelId: null,
    isFreeModel: false,
  })
}

export type GeminiRateLimitChoice = CloudRateLimitChoice
