import type { ResolvedAIProvider } from '@/types/agent-run'
import type { AIProviderId } from '@/lib/ai/types'
import { useAgentRunStore } from '@/store/useAgentRunStore'

export type RuntimeProviderId = AIProviderId | ResolvedAIProvider

export function formatActiveProviderLog(
  provider: RuntimeProviderId,
  reason?: string
): string {
  return reason
    ? `activeProvider=${provider} reason=${reason}`
    : `activeProvider=${provider}`
}

/** Update run + UI to the provider actually executing generation. */
export function publishActiveProvider(
  provider: RuntimeProviderId,
  opts?: {
    reason?: string
    routingReason?: string
    model?: string
    onLog?: (line: string) => void
  }
): void {
  opts?.onLog?.(formatActiveProviderLog(provider, opts.reason))

  const store = useAgentRunStore.getState()
  const ar = store.activeRun
  if (!ar) return

  const nextProvider = provider as ResolvedAIProvider
  const prev = ar.activeProvider ?? ar.resolvedProvider
  if (prev !== nextProvider && nextProvider !== 'anthropic') {
    store.clearProviderDiagnostics()
  }

  store.updateActiveRunProvider({
    activeProvider: nextProvider,
    resolvedProvider: nextProvider,
    resolvedModel: opts?.model ?? ar.resolvedModel ?? '',
    routingReason:
      opts?.routingReason ?? opts?.reason ?? `activeProvider=${nextProvider}`,
  })
}

export function resolveRunActiveProvider(
  run?: {
    activeProvider?: ResolvedAIProvider
    resolvedProvider?: ResolvedAIProvider
  } | null
): ResolvedAIProvider | undefined {
  return run?.activeProvider ?? run?.resolvedProvider
}
