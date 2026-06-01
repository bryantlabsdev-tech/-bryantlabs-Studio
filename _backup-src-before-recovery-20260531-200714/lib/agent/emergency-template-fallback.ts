import type { AppSettings } from '@/types'

/** Shown in stream/status when a built-in template is applied (setting must be ON). */
export const EMERGENCY_FALLBACK_USED_MESSAGE = 'Emergency fallback template used'

/** Built-in app templates are disabled — model-generated code only. */
export function isEmergencyTemplateFallbackEnabled(
  _settings?: AppSettings | null
): boolean {
  return false
}
