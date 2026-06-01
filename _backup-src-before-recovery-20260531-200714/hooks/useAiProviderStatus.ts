import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store/useAppStore'
import {
  checkProviderHealth,
  formatProviderStatusText,
  PROVIDER_DISPLAY_NAMES,
  resolveEffectiveAiProvider,
  type EffectiveAiProviderId,
  type ProviderHealthState,
} from '@/lib/ai/provider-status'
import {
  getAgentProviderOverride,
  subscribeAgentProviderOverride,
} from '@/lib/ai/provider-override'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import {
  errorKindToRecoveryCategory,
  friendlyProviderName,
  isSoftProviderThrottle,
} from '@/lib/ai/provider-error-ux'
import type { CloudRateLimitProvider } from '@/lib/ai/cloud-rate-limit'
import { useProviderConnectionTestStore } from '@/store/useProviderConnectionTestStore'

export interface AiProviderStatusView {
  providerId: EffectiveAiProviderId
  displayName: string
  state: ProviderHealthState
  statusText: string
  isOnline: boolean
  refresh: () => Promise<void>
}

export function useAiProviderStatus(pollMs = 20000): AiProviderStatusView {
  const settings = useAppStore((s) => s.settings)
  const providerDiagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const runActiveProvider =
    activeRun?.activeProvider ?? activeRun?.resolvedProvider
  const geminiTestSnapshot = useProviderConnectionTestStore((s) => s.gemini)
  const agentOverride = useSyncExternalStore(
    subscribeAgentProviderOverride,
    getAgentProviderOverride,
    getAgentProviderOverride
  )

  const providerId = useMemo((): EffectiveAiProviderId => {
    if (runActiveProvider) return runActiveProvider
    return resolveEffectiveAiProvider(settings, agentOverride)
  }, [runActiveProvider, settings, agentOverride])

  const displayName = PROVIDER_DISPLAY_NAMES[providerId]
  const [state, setState] = useState<ProviderHealthState>('checking')

  const connectionTestOverride = useMemo(() => {
    if (providerId !== 'gemini' || !geminiTestSnapshot) return null
    if (Date.now() - geminiTestSnapshot.testedAt > 15 * 60 * 1000) return null
    return geminiTestSnapshot
  }, [providerId, geminiTestSnapshot])

  const throttleOverride = useMemo(() => {
    if (!providerDiagnostics) return null
    if (
      providerId !== 'ollama' &&
      providerDiagnostics.provider !== providerId
    ) {
      return null
    }
    if (providerId === 'ollama' && providerDiagnostics.provider !== 'ollama') {
      return null
    }
    const name = friendlyProviderName(
      providerDiagnostics.provider as CloudRateLimitProvider
    )
    const cat = errorKindToRecoveryCategory(providerDiagnostics.lastErrorKind)
    if (isSoftProviderThrottle(providerDiagnostics.lastErrorKind)) {
      return {
        state: 'rate_limited' as const,
        statusText: `${name} rate limited`,
      }
    }
    if (cat === 'auth') {
      return { state: 'auth_issue' as const, statusText: `${name} auth issue` }
    }
    return null
  }, [providerDiagnostics, providerId])

  const refresh = useCallback(async () => {
    setState('checking')
    const next = await checkProviderHealth(settings, providerId)
    setState(next)
  }, [settings, providerId])

  useEffect(() => {
    void refresh()
    if (providerId !== 'ollama') return
    const id = setInterval(() => void refresh(), pollMs)
    return () => clearInterval(id)
  }, [refresh, pollMs, providerId])

  const agentGenerating =
    !!activeRun &&
    activeRun.status !== 'idle' &&
    activeRun.status !== 'completed' &&
    activeRun.status !== 'completed_partial' &&
    activeRun.status !== 'cancelled' &&
    activeRun.status !== 'failed' &&
    activeRun.status !== 'verification_failed'

  const resolvedState =
    connectionTestOverride?.state ?? throttleOverride?.state ?? state
  const runtimeStatusText =
    agentGenerating && runActiveProvider
      ? runActiveProvider === 'ollama'
        ? 'Ollama generating'
        : `${displayName} generating`
      : null
  const statusText =
    runtimeStatusText ??
    connectionTestOverride?.statusText ??
    throttleOverride?.statusText ??
    formatProviderStatusText(displayName, resolvedState)

  return {
    providerId,
    displayName,
    state: resolvedState,
    statusText,
    isOnline: resolvedState === 'online',
    refresh,
  }
}
