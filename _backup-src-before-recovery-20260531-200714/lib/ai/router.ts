import type { AppSettings } from '@/types'
import { ensureCloudContextConsent, type CloudConsentProvider } from '@/lib/ai/cloud-consent'
import { AIError } from '@/lib/ai/errors'
import { geminiProvider } from '@/lib/ai/providers/gemini-provider'
import { groqProvider } from '@/lib/ai/providers/groq-provider'
import { openrouterProvider } from '@/lib/ai/providers/openrouter-provider'
import { anthropicProvider } from '@/lib/ai/providers/anthropic-provider'
import { ollamaProvider } from '@/lib/ai/providers/ollama-provider'
import type { AIProvider } from '@/lib/ai/providers/types'
import { hasGeminiApiKey, isCloudBoostEnabled } from '@/lib/ai/settings'
import { hasGroqApiKey, isGroqEnabled } from '@/lib/ai/groq-settings'
import { hasOpenRouterApiKey, isOpenRouterEnabled } from '@/lib/ai/openrouter-settings'
import { hasAnthropicApiKey, isAnthropicEnabled } from '@/lib/ai/anthropic-settings'
import type {
  AIProviderId,
  AIProviderResolution,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'
import {
  CLOUD_PROMPT_TOO_LARGE_MESSAGE,
  isCloudTokenSaverEnabled,
  prepareCloudRequest,
  resolveCloudModelForEstimate,
  type CloudTokenSaverProvider,
} from '@/lib/ai/cloud-token-saver'
import { useCloudBoostStore } from '@/store/useCloudBoostStore'

export type { ChatCompletionMessage, StreamOptions } from '@/lib/ai/types'
export { AIError } from '@/lib/ai/errors'

function cloudHeavyRequestKind(kind: StreamOptions['requestKind']): boolean {
  return (
    kind === 'full_regeneration' ||
    kind === 'parse_recovery' ||
    kind === 'broad_rebuild' ||
    kind === 'multi_file' ||
    kind === 'plan' ||
    kind === 'patch'
  )
}

function shouldRouteToCloud(settings: AppSettings, opts?: StreamOptions): boolean {
  if (opts?.forceLocal || settings.offlineMode || settings.forceLocalGeneration === true) {
    return false
  }
  if (opts?.forceCloud) return true

  const kind = opts?.requestKind ?? 'general'
  if (cloudHeavyRequestKind(kind)) return true
  if (opts?.broadRebuild || opts?.multiFile || opts?.parseRecovery) return true
  if ((opts?.localFailureCount ?? 0) >= 2) return true
  if (kind === 'tool_loop' && (opts?.localFailureCount ?? 0) >= 1) return true

  return false
}

/** Decide whether this request should use Gemini Cloud Boost. */
export function shouldUseGeminiCloud(settings: AppSettings, opts?: StreamOptions): boolean {
  if (!shouldRouteToCloud(settings, opts)) return false
  const cloudAllowed = opts?.useAutoRouting
    ? !settings.cloudBoostDisabled && hasGeminiApiKey(settings)
    : isCloudBoostEnabled(settings)
  if (!cloudAllowed) return false
  if (opts?.preferredCloud && opts.preferredCloud !== 'gemini') return false
  if (
    settings.aiProvider === 'openrouter' ||
    settings.aiProvider === 'groq' ||
    settings.aiProvider === 'anthropic'
  ) {
    return false
  }
  return true
}

/** Decide whether this request should use OpenRouter cloud. */
export function shouldUseOpenRouterCloud(settings: AppSettings, opts?: StreamOptions): boolean {
  if (!shouldRouteToCloud(settings, opts)) return false
  const cloudAllowed = opts?.useAutoRouting
    ? !settings.cloudBoostDisabled && hasOpenRouterApiKey(settings)
    : isOpenRouterEnabled(settings)
  if (!cloudAllowed) return false
  if (opts?.preferredCloud && opts.preferredCloud !== 'openrouter') return false
  if (settings.aiProvider === 'openrouter') return true
  return opts?.preferredCloud === 'openrouter'
}

/** Decide whether this request should use Groq cloud. */
export function shouldUseGroqCloud(settings: AppSettings, opts?: StreamOptions): boolean {
  if (!shouldRouteToCloud(settings, opts)) return false
  const cloudAllowed = opts?.useAutoRouting
    ? !settings.cloudBoostDisabled && hasGroqApiKey(settings)
    : isGroqEnabled(settings)
  if (!cloudAllowed) return false
  if (opts?.preferredCloud && opts.preferredCloud !== 'groq') return false
  if (settings.aiProvider === 'groq') return true
  return opts?.preferredCloud === 'groq'
}

/** Decide whether this request should use Anthropic cloud. */
export function shouldUseAnthropicCloud(settings: AppSettings, opts?: StreamOptions): boolean {
  if (!shouldRouteToCloud(settings, opts)) return false
  const cloudAllowed = opts?.useAutoRouting
    ? !settings.cloudBoostDisabled && hasAnthropicApiKey(settings)
    : isAnthropicEnabled(settings)
  if (!cloudAllowed) return false
  if (opts?.preferredCloud && opts.preferredCloud !== 'anthropic') return false
  if (settings.aiProvider === 'anthropic') return true
  return opts?.preferredCloud === 'anthropic'
}

function resolveCloudProviderId(
  settings: AppSettings,
  opts?: StreamOptions
): AIProviderId | null {
  if (opts?.preferredCloud === 'groq' && shouldUseGroqCloud(settings, opts)) {
    return 'groq'
  }
  if (opts?.preferredCloud === 'openrouter' && shouldUseOpenRouterCloud(settings, opts)) {
    return 'openrouter'
  }
  if (opts?.preferredCloud === 'gemini' && shouldUseGeminiCloud(settings, opts)) {
    return 'gemini'
  }
  if (opts?.preferredCloud === 'anthropic' && shouldUseAnthropicCloud(settings, opts)) {
    return 'anthropic'
  }
  if (shouldUseGroqCloud(settings, opts)) return 'groq'
  if (shouldUseOpenRouterCloud(settings, opts)) return 'openrouter'
  if (shouldUseGeminiCloud(settings, opts)) return 'gemini'
  if (shouldUseAnthropicCloud(settings, opts)) return 'anthropic'
  return null
}

function providerForId(id: AIProviderId): AIProvider {
  if (id === 'gemini') return geminiProvider
  if (id === 'openrouter') return openrouterProvider
  if (id === 'groq') return groqProvider
  if (id === 'anthropic') return anthropicProvider
  return ollamaProvider
}

export function resolveProviderForRequest(
  settings: AppSettings,
  opts?: StreamOptions
): { provider: AIProvider; resolution: Omit<AIProviderResolution, 'model'> } {
  const cloudId = resolveCloudProviderId(settings, opts)
  if (cloudId) {
    return {
      provider: providerForId(cloudId),
      resolution: {
        providerId: cloudId,
        cloudBoost: true,
        reasons: buildRoutingReasons(settings, opts, cloudId),
      },
    }
  }
  return {
    provider: ollamaProvider,
    resolution: {
      providerId: 'ollama',
      cloudBoost: false,
      reasons: buildRoutingReasons(settings, opts, 'ollama'),
    },
  }
}

function buildRoutingReasons(
  settings: AppSettings,
  opts: StreamOptions | undefined,
  providerId: AIProviderId
): string[] {
  if (providerId === 'ollama') {
    if (settings.aiProvider === 'ollama') return ['provider=ollama']
    if (opts?.forceLocal) return ['force_local']
    if (settings.offlineMode) return ['offline_mode']
    return ['lightweight_task']
  }
  const reasons: string[] = [`provider=${providerId}`]
  if (opts?.forceCloud) reasons.push('force_cloud')
  if (opts?.preferredCloud) reasons.push(`preferredCloud=${opts.preferredCloud}`)
  if (opts?.requestKind) reasons.push(`requestKind=${opts.requestKind}`)
  if (opts?.broadRebuild) reasons.push('broad_rebuild')
  if (opts?.multiFile) reasons.push('multi_file')
  if (opts?.parseRecovery) reasons.push('parse_recovery')
  if ((opts?.localFailureCount ?? 0) >= 2) reasons.push('local_failures')
  return reasons
}

let cloudConfirmHandler: ((message: string) => boolean | Promise<boolean>) | null = null

export function setCloudConsentConfirmHandler(
  handler: ((message: string) => boolean | Promise<boolean>) | null
): void {
  cloudConfirmHandler = handler
}

export const setCloudBoostConfirmHandler = setCloudConsentConfirmHandler

function isCloudProviderId(id: AIProviderId): id is CloudTokenSaverProvider {
  return (
    id === 'gemini' ||
    id === 'openrouter' ||
    id === 'groq' ||
    id === 'anthropic'
  )
}

async function applyCloudTokenSaver(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  providerId: CloudTokenSaverProvider,
  options: StreamOptions | undefined,
  hooks?: {
    onConsentGranted?: () => void | Promise<void>
    onFullContextApproved?: () => void | Promise<void>
  }
): Promise<ChatCompletionMessage[]> {
  if (!isCloudTokenSaverEnabled(settings)) return messages

  const model = options?.model ?? resolveCloudModelForEstimate(settings, providerId)
  let prepared = prepareCloudRequest(settings, messages, providerId, model, {
    task: options?.cloudTask,
    isRetry: options?.isCloudRetry,
    needsDomVerification: options?.needsDomVerification,
    targetFiles: options?.cloudTargetFiles,
    requestKind: options?.requestKind,
    approveFullContext: options?.approveFullContext,
    lightweightCloud: options?.lightweightCloud,
  })

  options?.onCloudPromptEstimate?.(prepared.estimate)
  useCloudBoostStore.getState().setLastPromptEstimate(prepared.estimate)

  const sliceLog = prepared.estimate.fileSlices?.length
    ? ` · file slices: ${prepared.estimate.fileSlices.map((s) => `${s.path} -${s.reductionPercent}%`).join(', ')}`
    : ''
  console.info(
    `[cloud-token-saver] ~${prepared.estimate.estimatedTokens} tokens · ${providerId}/${model} · ${prepared.estimate.contextReason}${sliceLog}`
  )

  if (!prepared.blocked) return prepared.messages

  const confirm = cloudConfirmHandler ?? ((msg: string) => window.confirm(msg))
  const approved = await confirm(
    `${CLOUD_PROMPT_TOO_LARGE_MESSAGE}\n\nEstimated ~${prepared.estimate.estimatedTokens} tokens (cap ${prepared.estimate.maxTokens}).\nProvider: ${providerId} · ${model}\nReason: ${prepared.estimate.contextReason}\n\nApprove full context for this session (1 hour)?`
  )
  if (!approved) {
    throw new AIError(CLOUD_PROMPT_TOO_LARGE_MESSAGE, 'CLOUD_PROMPT_TOO_LARGE')
  }

  await hooks?.onFullContextApproved?.()
  prepared = prepareCloudRequest(settings, messages, providerId, model, {
    task: options?.cloudTask,
    isRetry: options?.isCloudRetry,
    needsDomVerification: options?.needsDomVerification,
    targetFiles: options?.cloudTargetFiles,
    requestKind: options?.requestKind,
    approveFullContext: true,
    lightweightCloud: options?.lightweightCloud,
  })
  options?.onCloudPromptEstimate?.(prepared.estimate)
  useCloudBoostStore.getState().setLastPromptEstimate(prepared.estimate)
  return prepared.messages
}

export async function streamChatCompletion(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  onDelta: (text: string) => void,
  options?: StreamOptions,
  hooks?: {
    onConsentGranted?: () => void | Promise<void>
    onFullContextApproved?: () => void | Promise<void>
  }
): Promise<string> {
  const { provider, resolution: base } = resolveProviderForRequest(settings, options)
  let outbound = messages

  if (isCloudProviderId(provider.id)) {
    const consent = await ensureCloudContextConsent(
      settings,
      messages,
      cloudConfirmHandler ?? ((msg) => window.confirm(msg)),
      provider.id as CloudConsentProvider
    )
    if (!consent.ok) {
      throw new AIError(
        'Cloud request cancelled — enable consent in Settings or use Local Ollama.',
        'CLOUD_CONSENT_DENIED'
      )
    }
    if (consent.consentGranted) {
      await hooks?.onConsentGranted?.()
    }

    outbound = await applyCloudTokenSaver(
      settings,
      messages,
      provider.id,
      options,
      hooks
    )
  }

  const result = await provider.streamChatCompletion(settings, outbound, onDelta, options)
  const full: AIProviderResolution = {
    ...base,
    model: result.resolution.model,
  }
  options?.onProviderResolved?.(full)
  console.info(
    `[ai] provider=${full.providerId} cloudBoost=${full.cloudBoost} model=${full.model} reasons=${full.reasons.join(',')}`
  )
  return result.text
}

export async function completeChat(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  options?: StreamOptions,
  hooks?: {
    onConsentGranted?: () => void | Promise<void>
  }
): Promise<string> {
  let result = ''
  await streamChatCompletion(
    settings,
    messages,
    (text) => {
      result = text
    },
    options,
    hooks
  )
  return result
}
