import type { AppSettings } from '@/types'
import type { AgentProviderOverride } from '@/types/agent-run'
import type { AIProviderId } from '@/lib/ai/types'
import { resolveCloudProviderList } from '@/lib/ai/cloud-provider-selection'
import { isForceLocalGeneration } from '@/lib/agent/greenfield-run-policy'
import {
  formatProviderSelectedWhenLocked,
  isProviderLockEnabled,
  lockedGenerationProviderOrder,
} from '@/lib/agent/provider-lock'

export interface ProviderSelection {
  primary: AIProviderId | 'ollama'
  fallbacks: Array<AIProviderId | 'ollama'>
  forceLocal: boolean
  logLine: string
}

export function selectGenerationProviders(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): ProviderSelection {
  if (isProviderLockEnabled(settings)) {
    const order = lockedGenerationProviderOrder(settings, opts)
    const primary = order[0] ?? 'ollama'
    return {
      primary,
      fallbacks: [],
      forceLocal: primary === 'ollama',
      logLine: formatProviderSelectedWhenLocked(primary),
    }
  }

  const forceLocal = isForceLocalGeneration(settings)
  const cloud = resolveCloudProviderList(settings, opts).providers
  const primary = forceLocal ? 'ollama' : (cloud[0] ?? 'ollama')
  const fallbacks: Array<AIProviderId | 'ollama'> = forceLocal
    ? []
    : [...cloud.slice(1), 'ollama']
  const logLine = formatProviderSelectedLog(primary, fallbacks)
  return { primary, fallbacks, forceLocal, logLine }
}

export function formatProviderSelectedLog(
  selected: AIProviderId | 'ollama',
  fallbacks: Array<AIProviderId | 'ollama'> = [],
  reason?: string
): string {
  const base = `providerSelected=${selected} providerFallback=${fallbacks.join(',') || 'none'}`
  return reason ? `${base} reason=${reason}` : base
}

export function cloudGenerationProviderOrder(
  settings: AppSettings
): Array<AIProviderId> {
  return generationProviderOrder(settings).filter((p): p is AIProviderId => p !== 'ollama')
}

export function formatProviderFailedLog(
  provider: string,
  reason: string,
  next?: string,
  opts?: { providerLocked?: boolean }
): string {
  const base = `providerFailed=${provider} reason=${reason.slice(0, 120)}`
  if (opts?.providerLocked) {
    return `${base} providerFallback=none reason=provider_locked`
  }
  return next ? `${base} providerFallback=${next}` : base
}

export function formatProviderHealthLog(provider: string, healthy: boolean, detail?: string): string {
  return `providerHealth=${provider} ok=${healthy}${detail ? ` detail=${detail.slice(0, 80)}` : ''}`
}

export function formatProviderResponseReceivedLog(provider: string): string {
  return `providerResponseReceived=${provider} true`
}

export function formatProviderParsedLog(parsed: boolean): string {
  return `providerParsed=${parsed}`
}

/** Ordered providers for one-shot generation (cloud first, then Ollama). */
export function generationProviderOrder(
  settings: AppSettings,
  opts?: { agentOverride?: AgentProviderOverride }
): Array<AIProviderId | 'ollama'> {
  const { primary, fallbacks } = selectGenerationProviders(settings, opts)
  const seen = new Set<string>()
  const order: Array<AIProviderId | 'ollama'> = []
  for (const p of [primary, ...fallbacks]) {
    if (seen.has(p)) continue
    seen.add(p)
    order.push(p)
  }
  return order
}

/**
 * Try providers in order until `run` returns a non-null result.
 */
export async function runWithProviderFailover<T>(opts: {
  settings: AppSettings
  log: (line: string) => void
  run: (provider: AIProviderId | 'ollama', useCloud: boolean) => Promise<T | null>
}): Promise<{ result: T; provider: AIProviderId | 'ollama' } | null> {
  const order = generationProviderOrder(opts.settings)
  opts.log(formatProviderSelectedLog(order[0] ?? 'ollama', order.slice(1)))

  for (let i = 0; i < order.length; i++) {
    const provider = order[i]!
    const useCloud = provider !== 'ollama'
    try {
      const result = await opts.run(provider, useCloud)
      if (result != null) {
        opts.log(formatProviderHealthLog(provider, true, 'generation_ok'))
        return { result, provider }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const next = order[i + 1]
      opts.log(
        formatProviderFailedLog(provider, msg, next, {
          providerLocked: isProviderLockEnabled(opts.settings),
        })
      )
    }
  }
  return null
}
