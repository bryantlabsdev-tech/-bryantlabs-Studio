/** Exponential backoff for cloud provider throttling (seconds). */
export const CLOUD_BACKOFF_SCHEDULE_SEC = [30, 60, 120, 300] as const

export const CLOUD_BACKOFF_MAX_SEC = 300

export function computeCloudBackoffSeconds(
  backoffAttempt: number,
  suggestedRetry?: number
): number {
  const scheduleIndex = Math.min(
    Math.max(0, backoffAttempt),
    CLOUD_BACKOFF_SCHEDULE_SEC.length - 1
  )
  const scheduled = CLOUD_BACKOFF_SCHEDULE_SEC[scheduleIndex]!
  const cappedSuggestion =
    suggestedRetry != null
      ? Math.min(CLOUD_BACKOFF_MAX_SEC, Math.max(1, Math.ceil(suggestedRetry)))
      : 0
  return Math.min(CLOUD_BACKOFF_MAX_SEC, Math.max(scheduled, cappedSuggestion))
}
