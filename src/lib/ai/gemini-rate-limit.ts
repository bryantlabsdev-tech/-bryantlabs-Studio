/** @deprecated Import from `@/lib/ai/cloud-rate-limit` */
export {
  DEFAULT_CLOUD_RATE_LIMIT_RETRY_SECONDS as DEFAULT_GEMINI_RATE_LIMIT_RETRY_SECONDS,
  isCloudRateLimitResponse as isGeminiRateLimitResponse,
  isCloudRateLimitError as isGeminiRateLimitError,
  parseRetryAfterHeader,
  parseRetryDelayFromMessage,
  resolveCloudRetrySeconds as resolveGeminiRetrySeconds,
  throwCloudRateLimitError as throwGeminiRateLimitError,
} from '@/lib/ai/cloud-rate-limit'
