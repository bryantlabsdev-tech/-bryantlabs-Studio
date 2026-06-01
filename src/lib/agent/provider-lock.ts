import type { AppSettings } from '@/types'
import type { AgentProviderOverride } from '@/types/agent-run'
import type { AIProviderId } from '@/lib/ai/types'
import {
  resolvePreferredCloudProviderId,
  resolveSelectedProviderDisplay,
} from '@/lib/ai/cloud-provider-selection'
import { preferenceToProviderId } from '@/lib/ai/provider-status'
import { isForceLocalGeneration } from '@/lib/agent/greenfield-run-policy'

export const PROVIDER_LOCKED_REASON = 'provider_locked'

export const LOG_CLOUD_BATCH_ABORT_LOCKED =
  'cloudBatchAborted=true reason=provider_locked'

export const LOG_BUNDLE_ABORT_LOCKED_CLOUD =
  'bundleGenerationAborted=true reason=provider_locked_cloud_exhausted'

export const LOG_LOCKED_CLOUD_RAW_ROUTING =
  'lockedCloudRouting=raw_single_file_sequence reason=avoid_json_bundle_truncation'

export function isProviderLockEnabled(settings: AppSettings): boolean {
  return settings.providerLockEnabled === true
}

export function formatProviderLockEnabledLog(enabled: boolean): string {
  return `providerLockEnabled=${enabled}`
}

export function formatProviderSelectedWhenLocked(
  provider: AIProviderId | 'ollama'
): string {
  return `providerSelected=${provider} providerFallback=none reason=${PROVIDER_LOCKED_REASON}`
}

/** Single provider for the whole run when lock is on. */
export function resolveLockedGenerationProviderId(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): AIProviderId | 'ollama' {
  const preferred = resolvePreferredCloudProviderId(settings, opts)
  if (preferred) return preferred

  if (isForceLocalGeneration(settings)) return 'ollama'

  const fromPreference = preferenceToProviderId(settings.aiProvider ?? 'ollama')
  return fromPreference
}

export function lockedGenerationProviderOrder(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): Array<AIProviderId | 'ollama'> {
  return [resolveLockedGenerationProviderId(settings, opts)]
}

/** Locked cloud providers use per-file raw generation instead of multi-file JSON bundles. */
export function shouldUseLockedCloudRawFileSequence(
  settings: AppSettings,
  pathCount: number,
  opts?: { agentOverride?: AgentProviderOverride }
): boolean {
  if (pathCount <= 0 || !isProviderLockEnabled(settings)) return false
  if (shouldUseOllamaFallbackWhenLocked(settings, opts)) return false
  return resolveLockedGenerationProviderId(settings, opts) !== 'ollama'
}

/** When lock pins a cloud provider, do not fall back to Ollama or other clouds. */
export function shouldUseOllamaFallbackWhenLocked(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): boolean {
  if (!isProviderLockEnabled(settings)) return true
  return resolveLockedGenerationProviderId(settings, opts) === 'ollama'
}

export function lockedCloudProviderIds(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): AIProviderId[] {
  const id = resolveLockedGenerationProviderId(settings, opts)
  return id === 'ollama' ? [] : [id]
}

export function formatProviderLockStatusLogs(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): string[] {
  if (!isProviderLockEnabled(settings)) return []
  const provider = resolveLockedGenerationProviderId(settings, opts)
  const selection = resolveSelectedProviderDisplay(settings, opts)
  return [
    formatProviderLockEnabledLog(true),
    formatProviderSelectedWhenLocked(provider),
    `providerLockSelectionRaw=${selection.raw}`,
  ]
}
