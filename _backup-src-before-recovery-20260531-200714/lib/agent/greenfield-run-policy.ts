import type { AppSettings } from '@/types'
import type { StreamOptions } from '@/lib/ai/types'
import { hasAnthropicApiKey, isAnthropicEnabled } from '@/lib/ai/anthropic-settings'
import { hasGeminiApiKey } from '@/lib/ai/settings'
import { hasGroqApiKey, isGroqEnabled } from '@/lib/ai/groq-settings'
import { hasOpenRouterApiKey, isOpenRouterEnabled } from '@/lib/ai/openrouter-settings'
import type { PerformanceTier } from '@/lib/performance/tier'

export function isForceLocalGeneration(settings: AppSettings): boolean {
  return settings.forceLocalGeneration === true
}

export function formatBroadUiProviderSelectionLocalOnlyLog(): string {
  return '[broad-ui-direct] provider_selection=local_only'
}

export function formatBroadUiSkippingCloudGenerationLog(): string {
  return '[broad-ui-direct] skipping_cloud_generation=true'
}

/** True when any cloud coding provider is configured. */
export function hasCloudCodingProvider(settings: AppSettings): boolean {
  if (settings.offlineMode || settings.cloudBoostDisabled || isForceLocalGeneration(settings)) {
    return false
  }
  return (
    hasGeminiApiKey(settings) ||
    isGroqEnabled(settings) ||
    isOpenRouterEnabled(settings) ||
    isAnthropicEnabled(settings) ||
    hasGroqApiKey(settings) ||
    hasOpenRouterApiKey(settings) ||
    hasAnthropicApiKey(settings)
  )
}

export function shouldPreferCloudForGreenfield(
  settings: AppSettings,
  scaffoldMode: boolean
): boolean {
  if (isForceLocalGeneration(settings)) return false
  return scaffoldMode && hasCloudCodingProvider(settings)
}

/** Boost routing for greenfield multi-file builds. */
export function applyGreenfieldStreamOptions(
  base: StreamOptions,
  opts: { scaffoldMode?: boolean; settings: AppSettings }
): StreamOptions {
  if (!opts.scaffoldMode) return base
  const preferCloud = shouldPreferCloudForGreenfield(opts.settings, true)
  return {
    ...base,
    broadRebuild: true,
    multiFile: true,
    requestKind: base.requestKind ?? 'plan',
    forceCloud: preferCloud ? true : base.forceCloud,
    localFailureCount: preferCloud ? 2 : base.localFailureCount,
  }
}

/** Greenfield runs always get install + tsc + build, even on Fast tier. */
export function requiresFullGreenfieldVerification(opts: {
  runStartedAsGreenfield: boolean
  lightVerification: boolean
}): boolean {
  return opts.runStartedAsGreenfield || !opts.lightVerification
}

export function effectiveMaxRunAttempts(opts: {
  baseMax: number
  runStartedAsGreenfield: boolean
}): number {
  return opts.runStartedAsGreenfield ? Math.max(opts.baseMax, 6) : opts.baseMax
}

export function effectiveOutcomeAttemptCap(opts: {
  maxAttempts: number
  runStartedAsGreenfield: boolean
}): number {
  return opts.runStartedAsGreenfield ? Math.max(opts.maxAttempts, 6) : opts.maxAttempts
}

export function recommendPerformanceTierForScaffold(
  current: PerformanceTier | undefined
): PerformanceTier {
  if (current === 'deep') return 'deep'
  if (current === 'balanced') return 'balanced'
  return 'balanced'
}

export function formatGreenfieldRunHints(opts: {
  scaffoldMode: boolean
  settings: AppSettings
  tier: PerformanceTier
}): string[] {
  if (!opts.scaffoldMode) return []
  const hints: string[] = []
  if (opts.tier === 'fast') {
    hints.push(
      'Greenfield build: Fast tier still runs full tsc/build for from-scratch apps; other tasks may use light verification.'
    )
  }
  if (isForceLocalGeneration(opts.settings)) {
    hints.push(
      'Greenfield build: forceLocalGeneration is on — all generation uses local Ollama (debug).'
    )
  } else if (shouldPreferCloudForGreenfield(opts.settings, true)) {
    hints.push('Greenfield build: cloud provider available — routing heavy steps to cloud when configured.')
  } else if (!opts.settings.offlineMode) {
    hints.push(
      'Greenfield build: add a cloud API key in Settings for better multi-file app generation (optional).'
    )
  }
  return hints
}
