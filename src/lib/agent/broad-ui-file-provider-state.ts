import type { AIProviderId } from '@/lib/ai/types'

export function formatCloudProviderDisabledForFileLog(
  path: string,
  provider: string
): string {
  return `[broad-ui-direct] cloud_provider_disabled_for_file file=${path} provider=${provider}`
}

export function formatSkippingCloudRetryForFileLog(path: string, reason: string): string {
  return (
    `[broad-ui-direct] skipping_cloud_retry_for_file file=${path} ` +
    `reason=${reason.replace(/"/g, "'")}`
  )
}

export function formatIgnoringLateCloudResultLog(path: string, provider: string): string {
  return (
    `[broad-ui-direct] ignoring_late_cloud_result file=${path} provider=${provider} ` +
    `reason=local_fallback_active`
  )
}

export function formatLocalFallbackResultLog(opts: {
  path: string
  provider: string
  chars: number
}): string {
  return (
    `[broad-ui-direct] local_fallback_result file=${opts.path} provider=${opts.provider} ` +
    `chars=${opts.chars}`
  )
}

export function formatLocalFallbackAppliedLog(path: string): string {
  return `[broad-ui-direct] local_fallback_applied file=${path}`
}

/** Per-file cloud/local provider gating for broad UI direct generation (one run). */
export class BroadUiFileProviderState {
  private readonly timedOutProvidersByFile = new Map<string, Set<string>>()
  private readonly localFallbackActive = new Set<string>()
  private readonly cloudAbortByFile = new Map<string, AbortController>()

  isProviderDisabledForFile(path: string, provider: AIProviderId | string): boolean {
    return this.timedOutProvidersByFile.get(path)?.has(provider) === true
  }

  isLocalFallbackActive(path: string): boolean {
    return this.localFallbackActive.has(path)
  }

  shouldSkipCloudAttempt(path: string, provider: AIProviderId | string): boolean {
    return (
      this.isLocalFallbackActive(path) ||
      this.isProviderDisabledForFile(path, provider)
    )
  }

  markProviderTimedOut(path: string, provider: AIProviderId | string): void {
    let set = this.timedOutProvidersByFile.get(path)
    if (!set) {
      set = new Set()
      this.timedOutProvidersByFile.set(path, set)
    }
    set.add(provider)
    this.abortCloudForFile(path)
  }

  beginLocalFallback(path: string): void {
    this.localFallbackActive.add(path)
    this.abortCloudForFile(path)
  }

  /** Signal for the current in-flight cloud request (aborted on timeout or fallback). */
  beginCloudAttempt(path: string): AbortSignal {
    this.abortCloudForFile(path)
    const controller = new AbortController()
    this.cloudAbortByFile.set(path, controller)
    return controller.signal
  }

  abortCloudForFile(path: string): void {
    const controller = this.cloudAbortByFile.get(path)
    if (controller && !controller.signal.aborted) {
      controller.abort()
    }
    this.cloudAbortByFile.delete(path)
  }
}

export function createBroadUiFileProviderState(): BroadUiFileProviderState {
  return new BroadUiFileProviderState()
}
