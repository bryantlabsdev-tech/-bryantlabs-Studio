import { completeChat, streamChatCompletion } from '@/lib/ai'
import { AIError } from '@/lib/ai/errors'
import { computeCloudBackoffSeconds } from '@/lib/ai/cloud-rate-limit-backoff'
import {
  cloudProviderLabel,
  cloudRateLimitProviderFromError,
  isCloudRateLimitError,
} from '@/lib/ai/cloud-rate-limit'
import {
  waitForCloudRateLimitRecovery,
  type CloudRateLimitChoice,
} from '@/lib/ai/cloud-rate-limit-recovery'
import {
  getNextOpenRouterFreeModel,
  isOpenRouterFreeModel,
} from '@/lib/ai/openrouter-free-model-fallback'
import {
  classifyProviderError,
  isProviderThrottleError,
} from '@/lib/ai/provider-diagnostics'
import { isSoftProviderThrottle } from '@/lib/ai/provider-error-ux'
import {
  applyLightweightCloudOptions,
  applyProactiveOutputCap,
  applyReducedOutputOptions,
} from '@/lib/ai/provider-output-guard'
import type { ChatCompletionMessage, StreamOptions } from '@/lib/ai/types'
import type { AppSettings } from '@/types'
import { listConfiguredCloudProviderIds } from '@/lib/ai/cloud-provider-selection'
import { isProviderLockEnabled } from '@/lib/agent/provider-lock'
import { RunPausedForLaterError } from '@/lib/agent/run-paused-error'
import {
  LOG_PLANNING_TIMEOUT,
  LOG_PLANNING_TIMEOUT_TIMER_STARTED,
  resolvePlanningChatTimeoutMs,
  runTimedStage,
} from '@/lib/agent/agent-stage-timeout'
import {
  isOpenRouterModelUnavailableError,
  OPENROUTER_MODEL_UNAVAILABLE_MESSAGE,
  OpenRouterModelUnavailableError,
} from '@/lib/ai/openrouter-errors'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAppStore } from '@/store/useAppStore'
import { useCloudBoostStore } from '@/store/useCloudBoostStore'
import type { AgentProviderOverride, ResolvedAIProvider } from '@/types/agent-run'

function buildRoutingReason(
  override: AgentProviderOverride | undefined,
  provider: ResolvedAIProvider,
  reasons: string[]
): string {
  if (override === 'gemini_cloud_boost') return 'User selected Gemini in agent bar'
  if (override === 'openrouter_cloud') return 'User selected OpenRouter in agent bar'
  if (override === 'groq_cloud') return 'User selected Groq in agent bar'
  if (override === 'anthropic_cloud') return 'User selected Anthropic Claude in agent bar'
  if (override === 'ollama_local') return 'User selected Ollama Local in agent bar'
  if (override === 'auto') {
    const label =
      provider === 'gemini'
        ? 'Gemini'
        : provider === 'openrouter'
          ? 'OpenRouter'
          : provider === 'groq'
            ? 'Groq'
            : provider === 'anthropic'
              ? 'Claude'
            : 'Local'
    return `Auto routing selected ${label}`
  }
  if (override === 'settings_default') {
    const label =
      provider === 'gemini'
        ? 'Gemini'
        : provider === 'openrouter'
          ? 'OpenRouter'
          : provider === 'groq'
            ? 'Groq'
            : provider === 'anthropic'
              ? 'Claude'
            : 'Local'
    return `Settings default routed to ${label}`
  }
  return reasons.join(', ') || 'router decision'
}

/** Lock stream options to an explicit provider (bundle/cloud fallback). */
export function applyResolvedProviderLock(options: StreamOptions): StreamOptions {
  const resolved = options.resolvedProvider
  if (!resolved) return options

  if (resolved === 'ollama') {
    return {
      ...options,
      forceLocal: true,
      forceCloud: false,
      useAutoRouting: false,
      preferredCloud: undefined,
    }
  }

  return {
    ...options,
    forceLocal: false,
    forceCloud: true,
    useAutoRouting: false,
    preferredCloud: resolved,
  }
}

export function applyAgentProviderOverride(
  options: StreamOptions | undefined,
  override: AgentProviderOverride | undefined
): StreamOptions {
  if (options?.resolvedProvider) {
    return applyResolvedProviderLock(options)
  }
  const base: StreamOptions = { ...(options ?? {}) }
  if (!override || override === 'settings_default') {
    return base
  }
  if (override === 'ollama_local') {
    base.forceLocal = true
    base.forceCloud = false
    base.useAutoRouting = false
    base.preferredCloud = undefined
    return base
  }
  if (override === 'gemini_cloud_boost') {
    base.forceCloud = true
    base.forceLocal = false
    base.useAutoRouting = true
    base.preferredCloud = 'gemini'
    return base
  }
  if (override === 'openrouter_cloud') {
    base.forceCloud = true
    base.forceLocal = false
    base.useAutoRouting = true
    base.preferredCloud = 'openrouter'
    return base
  }
  if (override === 'groq_cloud') {
    base.forceCloud = true
    base.forceLocal = false
    base.useAutoRouting = true
    base.preferredCloud = 'groq'
    return base
  }
  if (override === 'anthropic_cloud') {
    base.forceCloud = true
    base.forceLocal = false
    base.useAutoRouting = true
    base.preferredCloud = 'anthropic'
    return base
  }
  base.forceCloud = false
  base.forceLocal = false
  base.useAutoRouting = true
  base.preferredCloud = undefined
  return base
}

function withAgentHooks(options?: StreamOptions): StreamOptions | undefined {
  const activeRun = useAgentRunStore.getState().activeRun
  const override = activeRun?.selectedProviderOverride
  const withOverride = options?.resolvedProvider
    ? applyResolvedProviderLock(options)
    : applyAgentProviderOverride(options, override)
  if (!options) {
    return {
      ...withOverride,
      onProviderResolved: (r) => {
        useCloudBoostStore.getState().setLastResolution(r)
        useAgentRunStore.getState().updateActiveRunProvider({
          activeProvider: r.providerId,
          resolvedProvider: r.providerId,
          resolvedModel: r.model,
          routingReason: buildRoutingReason(override, r.providerId, r.reasons),
        })
      },
    }
  }
  const prev = options.onProviderResolved
  return {
    ...withOverride,
    onProviderResolved: (r) => {
      useCloudBoostStore.getState().setLastResolution(r)
      useAgentRunStore.getState().updateActiveRunProvider({
        resolvedProvider: r.providerId,
        resolvedModel: r.model,
        routingReason: buildRoutingReason(override, r.providerId, r.reasons),
      })
      prev?.(r)
    },
  }
}

const consentHooks = {
  onConsentGranted: async () => {
    await useAppStore.getState().setSettings({ cloudContextConsentAt: Date.now() })
  },
  onFullContextApproved: async () => {
    await useAppStore.getState().setSettings({ cloudFullContextApprovedAt: Date.now() })
  },
}

function applyOllamaFallbackOptions(options?: StreamOptions): StreamOptions {
  return {
    ...(options ?? {}),
    forceLocal: true,
    forceCloud: false,
    useAutoRouting: false,
    preferredCloud: undefined,
  }
}

/**
 * Automatic local fallback when a cloud provider fails (non-throttle).
 *
 * Policy: only degrade to Ollama when the user has NO cloud provider available
 * (no configured cloud API keys). If cloud providers exist, we do NOT silently
 * switch the whole run to local — the cloud error is surfaced/handled instead.
 * If the user explicitly selected Ollama, the run is already on Ollama (no
 * "fallback" needed).
 */
function shouldAutoFallbackToOllama(
  err: unknown,
  _options?: StreamOptions
): boolean {
  const settings = useAppStore.getState().settings
  if (isProviderLockEnabled(settings)) return false
  if (!(err instanceof AIError)) return false
  if (isProviderThrottleError(err) || isCloudRateLimitError(err)) return false
  const override = useAgentRunStore.getState().activeRun?.selectedProviderOverride
  if (override === 'ollama_local') return false
  // Cloud is available → keep using cloud (surface the error); never auto-degrade.
  const cloudAvailable = listConfiguredCloudProviderIds(settings).length > 0
  return !cloudAvailable
}

function announceAutoOllamaFallback(err: AIError): void {
  const ar = useAgentRunStore.getState().activeRun
  const msg = `Cloud provider error (${err.code}) — retrying with Local Ollama…`
  if (ar) {
    useAgentRunStore.setState({
      activeRun: {
        ...ar,
        selectedProviderOverride: 'ollama_local',
        routingReason: 'Automatic fallback after cloud provider error',
        streamLog: [
          ...ar.streamLog,
          {
            id: `auto-ollama-${Date.now()}`,
            type: 'status' as const,
            message: msg,
            ts: Date.now(),
          },
        ].slice(-150),
        updatedAt: Date.now(),
      },
    })
  }
}

function resolveActiveCloudModel(settings: AppSettings): string {
  const ar = useAgentRunStore.getState().activeRun
  if (ar?.resolvedModel) return ar.resolvedModel
  if (settings.aiProvider === 'openrouter') {
    return settings.openrouterModel ?? ''
  }
  if (settings.aiProvider === 'groq') {
    return settings.groqModel ?? ''
  }
  if (settings.aiProvider === 'anthropic') {
    return settings.anthropicModel ?? ''
  }
  return settings.geminiModel ?? ''
}

async function waitForProviderThrottle(
  err: AIError,
  ctx: {
    backoffAttempt: number
    requestStartedAt: number
    model: string
  }
): Promise<CloudRateLimitChoice> {
  const classified =
    classifyProviderError(err) ??
    (isCloudRateLimitError(err)
      ? {
          kind: 'rate_limited' as const,
          message: err.message,
          provider: cloudRateLimitProviderFromError(err),
        }
      : null)

  if (!classified) throw err

  const provider = classified.provider
  const retryAfter = computeCloudBackoffSeconds(
    ctx.backoffAttempt,
    err.retryAfterSeconds
  )
  const isFreeModel =
    provider === 'openrouter' && isOpenRouterFreeModel(ctx.model)
  const nextFreeModelId =
    provider === 'openrouter' ? getNextOpenRouterFreeModel(ctx.model) : null
  const suggestFreeModelSwitch =
    isFreeModel &&
    isSoftProviderThrottle(classified.kind) &&
    ctx.backoffAttempt >= 1

  return waitForCloudRateLimitRecovery({
    provider,
    model: ctx.model,
    requestStartedAt: ctx.requestStartedAt,
    retryCount: ctx.backoffAttempt + 1,
    backoffAttempt: ctx.backoffAttempt,
    lastErrorKind: classified.kind,
    lastErrorMessage: classified.message,
    retryAfterSeconds:
      classified.kind === 'rate_limited' ? retryAfter : 0,
    suggestFreeModelSwitch,
    nextFreeModelId,
    isFreeModel,
  })
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function invokeWithCloudRateLimitRecovery(
  invoke: (options?: StreamOptions) => Promise<string>,
  options?: StreamOptions
): Promise<string> {
  let currentOptions = applyProactiveOutputCap(options)
  let backoffAttempt = 0
  let didAutoRetryReduced = false
  let didAutoOllamaFallback = false
  const requestStartedAt = Date.now()

  for (;;) {
    try {
      const result = await invoke(withAgentHooks(currentOptions))
      useAgentRunStore.getState().clearProviderDiagnostics()
      return result
    } catch (err) {
      if (isOpenRouterModelUnavailableError(err)) {
        throw err instanceof OpenRouterModelUnavailableError
          ? err
          : new OpenRouterModelUnavailableError(
              err instanceof Error ? err.message : OPENROUTER_MODEL_UNAVAILABLE_MESSAGE
            )
      }

      const throttleErr =
        err instanceof AIError &&
        (isProviderThrottleError(err) || isCloudRateLimitError(err))
          ? err
          : null

      if (throttleErr) {
        const classified =
          classifyProviderError(throttleErr) ??
          (isCloudRateLimitError(throttleErr)
            ? {
                kind: 'rate_limited' as const,
                message: throttleErr.message,
                provider: cloudRateLimitProviderFromError(throttleErr),
              }
            : null)

        if (
          classified &&
          isSoftProviderThrottle(classified.kind) &&
          !didAutoRetryReduced &&
          backoffAttempt === 0
        ) {
          didAutoRetryReduced = true
          currentOptions = applyReducedOutputOptions(currentOptions)
          await sleepMs(1200)
          continue
        }

        const settings = useAppStore.getState().settings
        const model = resolveActiveCloudModel(settings)
        const choice = await waitForProviderThrottle(throttleErr, {
          backoffAttempt,
          requestStartedAt,
          model,
        })

        if (choice === 'retry_reduced') {
          currentOptions = applyReducedOutputOptions(currentOptions)
          backoffAttempt = 0
          continue
        }

        if (choice === 'retry_lightweight') {
          currentOptions = applyLightweightCloudOptions(currentOptions)
          backoffAttempt = 0
          continue
        }

        if (choice === 'save_later') {
          const classified = classifyProviderError(throttleErr)!
          throw new RunPausedForLaterError(
            `${cloudProviderLabel(classified.provider)} throttled — task saved. Resume when ready.`
          )
        }

        if (choice === 'ollama') {
          if (isProviderLockEnabled(settings)) {
            throw throttleErr
          }
          const ar = useAgentRunStore.getState().activeRun
          if (ar) {
            useAgentRunStore.setState({
              activeRun: {
                ...ar,
                selectedProviderOverride: 'ollama_local',
                updatedAt: Date.now(),
              },
            })
          }
          currentOptions = applyOllamaFallbackOptions(currentOptions)
          backoffAttempt = 0
          continue
        }

        if (choice === 'try_free_model') {
          if (isProviderLockEnabled(settings)) {
            throw throttleErr
          }
          const next = useAgentRunStore.getState().providerDiagnostics?.nextFreeModelId
          if (next) {
            await useAppStore.getState().setSettings({ openrouterModel: next })
            currentOptions = { ...currentOptions, model: next }
            backoffAttempt = 0
            continue
          }
        }

        backoffAttempt += 1
        continue
      }

      if (
        !didAutoOllamaFallback &&
        shouldAutoFallbackToOllama(err, currentOptions)
      ) {
        didAutoOllamaFallback = true
        announceAutoOllamaFallback(err as AIError)
        currentOptions = applyOllamaFallbackOptions(currentOptions)
        backoffAttempt = 0
        continue
      }

      throw err
    }
  }
}

/** Agent/tool-loop completions — cloud consent + provider badge state. */
export async function completeChatForAgent(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  options?: StreamOptions
): Promise<string> {
  const run = () =>
    invokeWithCloudRateLimitRecovery(
      (opts) => completeChat(settings, messages, opts, consentHooks),
      options
    )

  if (options?.requestKind === 'plan' && !options.skipPlanningStageTimeout) {
    return runTimedStage({
      stage: 'completeChatForAgent_plan',
      timeoutMs: options.planningTimeoutMs ?? resolvePlanningChatTimeoutMs(),
      timerStartedLog: LOG_PLANNING_TIMEOUT_TIMER_STARTED,
      timeoutLog: LOG_PLANNING_TIMEOUT,
      timeoutCode: 'planning_timeout',
      run,
    })
  }

  return run()
}

export async function streamChatForAgent(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  onDelta: (text: string) => void,
  options?: StreamOptions
): Promise<string> {
  return invokeWithCloudRateLimitRecovery(
    (opts) =>
      streamChatCompletion(settings, messages, onDelta, opts, consentHooks),
    options
  )
}

export { AIError, isCloudRateLimitError, isCloudRateLimitError as isGeminiRateLimitError }
