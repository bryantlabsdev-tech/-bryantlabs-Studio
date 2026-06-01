import { OLLAMA_OFFLINE_MESSAGE } from '@/lib/ollama'
import { AIError } from '@/lib/ai/errors'
import {
  checkOllamaProviderHealthWithRetry,
  isOllamaConnectionLostError,
  isOllamaUnstableConnectionError,
  OLLAMA_GENERATION_CONNECTION_RETRY_MS,
  OLLAMA_NOT_RUNNING_CODE as OLLAMA_NOT_RUNNING,
  OLLAMA_UNSTABLE_AFTER_HEALTH_MESSAGE,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_MESSAGE,
  OllamaUnstableConnectionError,
  quickOllamaHealthRecheck,
  runOllamaGenerationAfterHealth,
  type OllamaGenerationRunContext,
  type OllamaTagsProbeResult,
} from '@/lib/agent/ollama-provider-health'
import { isCloudDirectGenTimeoutError } from '@/lib/agent/cloud-direct-gen-timeout'
import {
  isLocalDirectGenTimeoutError,
  LOCAL_GENERATION_TIMEOUT_CODE,
} from '@/lib/agent/local-direct-gen-timeout'
import { CLOUD_GENERATION_TIMEOUT_CODE } from '@/lib/agent/cloud-direct-gen-timeout'

export const OLLAMA_NOT_RUNNING_CODE = OLLAMA_NOT_RUNNING
export {
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_CODE,
  OllamaUnstableConnectionError,
  runOllamaGenerationAfterHealth,
  quickOllamaHealthRecheck,
  type OllamaGenerationRunContext,
} from '@/lib/agent/ollama-provider-health'
export const OLLAMA_UNSTABLE_SINGLE_FILE_FIX = OLLAMA_UNSTABLE_SINGLE_FILE_MESSAGE
export const INTERNAL_AGENT_SOURCE_ERROR_CODE = 'internal_agent_source_error'

export const OLLAMA_NOT_RUNNING_FIX =
  'Open Terminal and run: ollama serve, or enable a cloud provider.'

export const OLLAMA_UNSTABLE_FIX = OLLAMA_UNSTABLE_AFTER_HEALTH_MESSAGE

export function isOllamaUnreachableMessage(message: string): boolean {
  const m = message.toLowerCase()
  return (
    m.includes('ollama is not running') ||
    m.includes('econnrefused') ||
    m.includes('econnreset') ||
    m.includes('connection refused') ||
    m.includes('connection reset') ||
    m.includes('cannot connect to ollama') ||
    m.includes(OLLAMA_OFFLINE_MESSAGE.toLowerCase())
  )
}

/** Missing import, renamed helper, or other BLAI runtime bug — not a model timeout. */
export function isBlaiInternalRuntimeError(error: unknown): boolean {
  if (error instanceof ReferenceError) return true
  const msg = error instanceof Error ? error.message : String(error)
  return /\bis not defined\b/i.test(msg) || /\bis not a function\b/i.test(msg)
}

export interface ClassifyOllamaGenerationOpts {
  providerHealthPassed?: boolean
  connectionUnstable?: boolean
}

/**
 * Classify Ollama generation errors. When health passed in this run, never returns ollama_not_running.
 */
export function classifyOllamaGenerationFailure(
  error: unknown,
  opts?: ClassifyOllamaGenerationOpts
): { reason: string; provider: 'ollama' } {
  if (!opts?.providerHealthPassed) {
    return classifyBroadUiProviderFailure(error, false)
  }

  if (isBlaiInternalRuntimeError(error)) {
    return { reason: INTERNAL_AGENT_SOURCE_ERROR_CODE, provider: 'ollama' }
  }

  if (isLocalDirectGenTimeoutError(error)) {
    return { reason: LOCAL_GENERATION_TIMEOUT_CODE, provider: 'ollama' }
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return { reason: LOCAL_GENERATION_TIMEOUT_CODE, provider: 'ollama' }
  }

  if (
    isOllamaUnstableConnectionError(error) ||
    opts?.connectionUnstable ||
    isOllamaConnectionLostError(error) ||
    (error instanceof AIError && error.code === 'OLLAMA_OFFLINE')
  ) {
    return { reason: OLLAMA_UNSTABLE_CODE, provider: 'ollama' }
  }

  const msg = error instanceof Error ? error.message : String(error)
  if (isOllamaUnreachableMessage(msg)) {
    return { reason: OLLAMA_UNSTABLE_CODE, provider: 'ollama' }
  }

  if (msg.trim()) {
    return { reason: msg.slice(0, 200), provider: 'ollama' }
  }

  return { reason: 'generation_failed', provider: 'ollama' }
}

/** Map provider errors to stable failure reason codes (not generic timeout). */
export function classifyBroadUiProviderFailure(
  error: unknown,
  useCloud: boolean,
  opts?: ClassifyOllamaGenerationOpts & { healthPassed?: boolean }
): { reason: string; provider: 'ollama' | 'cloud' } {
  const providerHealthPassed = opts?.providerHealthPassed ?? opts?.healthPassed

  if (!useCloud && providerHealthPassed) {
    return classifyOllamaGenerationFailure(error, {
      providerHealthPassed: true,
      connectionUnstable: opts?.connectionUnstable,
    })
  }

  const msg = error instanceof Error ? error.message : String(error)

  if (isBlaiInternalRuntimeError(error)) {
    return {
      reason: INTERNAL_AGENT_SOURCE_ERROR_CODE,
      provider: useCloud ? 'cloud' : 'ollama',
    }
  }

  if (!useCloud && (isOllamaUnstableConnectionError(error) || opts?.connectionUnstable)) {
    return { reason: OLLAMA_UNSTABLE_CODE, provider: 'ollama' }
  }

  if (isCloudDirectGenTimeoutError(error)) {
    return { reason: CLOUD_GENERATION_TIMEOUT_CODE, provider: 'cloud' }
  }
  if (isLocalDirectGenTimeoutError(error)) {
    return { reason: LOCAL_GENERATION_TIMEOUT_CODE, provider: 'ollama' }
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return {
      reason: useCloud ? CLOUD_GENERATION_TIMEOUT_CODE : LOCAL_GENERATION_TIMEOUT_CODE,
      provider: useCloud ? 'cloud' : 'ollama',
    }
  }

  if (!useCloud && isOllamaConnectionLostError(error)) {
    return { reason: OLLAMA_NOT_RUNNING_CODE, provider: 'ollama' }
  }

  if (!useCloud && isOllamaUnreachableMessage(msg)) {
    return { reason: OLLAMA_NOT_RUNNING_CODE, provider: 'ollama' }
  }

  if (!useCloud && msg.trim()) {
    return { reason: msg.slice(0, 200), provider: 'ollama' }
  }

  return {
    reason: msg.slice(0, 200) || 'generation_failed',
    provider: useCloud ? 'cloud' : 'ollama',
  }
}

export {
  formatProviderHealthCheckStartedLog,
  formatProviderHealthCheckFailedLog,
} from '@/lib/agent/ollama-provider-health'

export function formatGenerationFailureReasonLog(reason: string): string {
  return `generation_failure reason=${reason}`
}

export function formatBundleFetchFailedLog(
  provider: string,
  reason: string,
  detail?: string
): string {
  const extra = detail ? ` error="${detail.replace(/"/g, "'").slice(0, 120)}"` : ''
  return `[broad-ui-bundle] fetch_failed provider=${provider} reason=${reason}${extra}`
}

export async function checkOllamaProviderHealth(opts?: {
  onLog?: (line: string) => void
  probe?: (baseUrl: string) => Promise<OllamaTagsProbeResult>
  sleep?: (ms: number) => Promise<void>
}): Promise<
  | { ok: true; resolvedUrl?: string; connectionUnstable?: boolean; providerHealthPassed: true }
  | { ok: false; reason: typeof OLLAMA_NOT_RUNNING_CODE; providerHealthPassed: false }
> {
  const result = await checkOllamaProviderHealthWithRetry(opts)
  if (!result.ok) {
    opts?.onLog?.(formatGenerationFailureReasonLog(OLLAMA_NOT_RUNNING_CODE))
    return { ok: false, reason: OLLAMA_NOT_RUNNING_CODE, providerHealthPassed: false }
  }
  return {
    ok: true,
    resolvedUrl: result.resolvedUrl,
    connectionUnstable: result.connectionUnstable,
    providerHealthPassed: true,
  }
}

/** @deprecated Use runOllamaGenerationAfterHealth */
export async function runWithOllamaConnectionRetry<T>(
  run: () => Promise<T>,
  opts?: {
    onLog?: (line: string) => void
    healthPassed?: boolean
    connectionUnstable?: boolean
    sleep?: (ms: number) => Promise<void>
    retryDelayMs?: number
  }
): Promise<T> {
  return runOllamaGenerationAfterHealth(run, {
    onLog: opts?.onLog,
    ctx: {
      providerHealthPassed: opts?.healthPassed === true,
      connectionUnstable: opts?.connectionUnstable,
    },
    sleep: opts?.sleep,
    retryDelayMs: opts?.retryDelayMs,
  })
}

export type EnsureOllamaForLocalBundleResult =
  | { ok: true; connectionUnstable?: boolean; providerHealthPassed: true }
  | { ok: false; reason: string; detail?: string; providerHealthPassed: false }

/**
 * Preflight before local one-shot bundle fetch. Wraps checkOllamaProviderHealth with
 * defensive handling for missing/renamed helpers (ReferenceError → internal_agent_source_error).
 */
export async function runEnsureOllamaForLocalBundle(
  runHealth: (
    healthOpts?: { onLog?: (line: string) => void }
  ) => Promise<
    | { ok: true; connectionUnstable?: boolean; providerHealthPassed?: boolean }
    | { ok: false; reason: string; providerHealthPassed?: boolean }
  >,
  opts?: { onLog?: (line: string) => void }
): Promise<EnsureOllamaForLocalBundleResult> {
  try {
    const health = await runHealth(opts)
    if (!health.ok) {
      return { ok: false, reason: health.reason, providerHealthPassed: false }
    }
    return {
      ok: true,
      connectionUnstable: health.connectionUnstable,
      providerHealthPassed: true,
    }
  } catch (err) {
    const classified = classifyBroadUiProviderFailure(err, false)
    const detail = err instanceof Error ? err.message : String(err)
    opts?.onLog?.(
      formatProviderHealthCheckFailedLog('ollama', classified.reason)
    )
    opts?.onLog?.(formatGenerationFailureReasonLog(classified.reason))
    return { ok: false, reason: classified.reason, detail, providerHealthPassed: false }
  }
}

export async function ensureOllamaForLocalBundle(opts?: {
  onLog?: (line: string) => void
}): Promise<EnsureOllamaForLocalBundleResult> {
  return runEnsureOllamaForLocalBundle(checkOllamaProviderHealth, opts)
}

export { OLLAMA_GENERATION_CONNECTION_RETRY_MS } from '@/lib/agent/ollama-provider-health'
