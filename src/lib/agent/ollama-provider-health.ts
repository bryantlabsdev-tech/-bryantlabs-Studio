import { normalizeOllamaUrl } from '@/lib/ollama'

export const OLLAMA_NOT_RUNNING_CODE = 'ollama_not_running'
export const OLLAMA_UNSTABLE_CODE = 'ollama_unstable'
export const OLLAMA_UNSTABLE_SINGLE_FILE_CODE = 'ollama_unstable_single_file'
export const OLLAMA_GENERATION_CONNECTION_LOST_CODE = 'ollama_generation_connection_lost'

export const OLLAMA_HEALTH_PASSED_LOG = 'providerHealthPassed=true'
export const OLLAMA_GENERATION_STARTED_LOG = 'ollamaGenerationStarted=true'
export const OLLAMA_GENERATION_CONNECTION_LOST_LOG = 'ollamaGenerationConnectionLost=true'
export const OLLAMA_HEALTH_RECHECK_STARTED_LOG = 'ollamaHealthRecheckStarted=true'
export const OLLAMA_HEALTH_RECHECK_PASSED_LOG = 'ollamaHealthRecheckPassed=true'
export const OLLAMA_HEALTH_RECHECK_FAILED_LOG = 'ollamaHealthRecheckPassed=false'

export const OLLAMA_UNSTABLE_AFTER_HEALTH_MESSAGE =
  'Ollama was reachable during health check, but connection failed during generation.'

export const OLLAMA_UNSTABLE_SINGLE_FILE_MESSAGE =
  'Ollama connection failed even for a single-file generation request. Keep `ollama serve` running, use a smaller/faster model, or switch to a cloud provider.'

export const OLLAMA_HEALTH_BASE_URLS = [
  'http://localhost:11434',
  'http://127.0.0.1:11434',
] as const

/** Health probe rounds (3–5). */
export const OLLAMA_HEALTH_MIN_ROUNDS = 3
export const OLLAMA_HEALTH_MAX_ROUNDS = 5
export const OLLAMA_HEALTH_RETRY_DELAY_MS = 875
export const OLLAMA_GENERATION_CONNECTION_RETRY_MS = 1000

const PROBE_TIMEOUT_MS = 4000

export type OllamaTagsProbeResult = { ok: true } | { ok: false; reason: string }

export type OllamaHealthCheckResult =
  | { ok: true; resolvedUrl: string; connectionUnstable: boolean }
  | { ok: false; reason: typeof OLLAMA_NOT_RUNNING_CODE }

export async function probeOllamaTagsAtBase(
  baseUrl: string,
  externalSignal?: AbortSignal
): Promise<OllamaTagsProbeResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  if (externalSignal) {
    externalSignal.addEventListener('abort', () => controller.abort(), { once: true })
  }

  const tagsUrl = `${normalizeOllamaUrl(baseUrl)}/api/tags`
  try {
    const res = await fetch(tagsUrl, { method: 'GET', signal: controller.signal })
    if (res.ok) return { ok: true }
    return { ok: false, reason: `http_${res.status}` }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, reason: 'timeout' }
    }
    const msg = err instanceof Error ? err.message : String(err)
    if (/econnrefused/i.test(msg)) return { ok: false, reason: 'econnrefused' }
    if (/connection refused/i.test(msg)) return { ok: false, reason: 'connection_refused' }
    if (/failed to fetch/i.test(msg)) return { ok: false, reason: 'fetch_failed' }
    return { ok: false, reason: msg.slice(0, 80).replace(/\s+/g, '_') || 'network_error' }
  } finally {
    clearTimeout(timeout)
  }
}

export function formatOllamaHealthAttemptLog(attempt: number): string {
  return `ollamaHealthAttempt=${attempt}`
}

export function formatOllamaHealthAttemptFailedLog(reason?: string): string {
  return reason ? `ollamaHealthAttemptFailed reason=${reason}` : 'ollamaHealthAttemptFailed'
}

export function formatOllamaHealthAttemptPassedLog(attempt?: number): string {
  return attempt != null ? `ollamaHealthAttemptPassed=${attempt}` : 'ollamaHealthAttemptPassed'
}

export function formatOllamaConnectionUnstableLog(): string {
  return 'ollamaConnectionUnstable=true'
}

export function formatOllamaProviderHealthOkLog(resolvedUrl?: string): string {
  return resolvedUrl
    ? `providerHealth=ollama ok=true resolvedUrl=${resolvedUrl}`
    : 'providerHealth=ollama ok=true'
}

export function formatOllamaProviderHealthCheckFailedLog(
  reason: string,
  rounds: number
): string {
  return `providerHealthCheckFailed provider=ollama reason=${reason} attempts=${rounds}`
}

export function formatProviderHealthCheckStartedLog(provider: string): string {
  return `providerHealthCheckStarted provider=${provider}`
}

export function formatProviderHealthCheckFailedLog(
  provider: string,
  reason: string
): string {
  return `providerHealthCheckFailed provider=${provider} reason=${reason}`
}

function delay(ms: number, sleep?: (ms: number) => Promise<void>): Promise<void> {
  return sleep ? sleep(ms) : new Promise((resolve) => setTimeout(resolve, ms))
}

export async function checkOllamaProviderHealthWithRetry(opts?: {
  onLog?: (line: string) => void
  probe?: (baseUrl: string) => Promise<OllamaTagsProbeResult>
  sleep?: (ms: number) => Promise<void>
  maxRounds?: number
  retryDelayMs?: number
}): Promise<OllamaHealthCheckResult> {
  const onLog = opts?.onLog ?? (() => {})
  const probe = opts?.probe ?? probeOllamaTagsAtBase
  const maxRounds = Math.min(
    OLLAMA_HEALTH_MAX_ROUNDS,
    Math.max(OLLAMA_HEALTH_MIN_ROUNDS, opts?.maxRounds ?? OLLAMA_HEALTH_MAX_ROUNDS)
  )
  const retryDelayMs = opts?.retryDelayMs ?? OLLAMA_HEALTH_RETRY_DELAY_MS

  onLog(formatProviderHealthCheckStartedLog('ollama'))

  let attempt = 0
  let hadFailure = false

  for (let round = 1; round <= maxRounds; round++) {
    for (const base of OLLAMA_HEALTH_BASE_URLS) {
      attempt++
      onLog(formatOllamaHealthAttemptLog(attempt))

      const result = await probe(base)
      if (result.ok) {
        const resolvedUrl = normalizeOllamaUrl(base)
        const connectionUnstable = hadFailure
        onLog(formatOllamaHealthAttemptPassedLog(attempt))
        if (connectionUnstable) {
          onLog(formatOllamaConnectionUnstableLog())
        }
        onLog(formatOllamaProviderHealthOkLog(resolvedUrl))
        onLog(OLLAMA_HEALTH_PASSED_LOG)
        return { ok: true, resolvedUrl, connectionUnstable }
      }

      hadFailure = true
      onLog(formatOllamaHealthAttemptFailedLog(result.reason))
    }

    if (round < maxRounds) {
      await delay(retryDelayMs, opts?.sleep)
    }
  }

  onLog(formatOllamaProviderHealthCheckFailedLog(OLLAMA_NOT_RUNNING_CODE, maxRounds))
  onLog(formatProviderHealthCheckFailedLog('ollama', OLLAMA_NOT_RUNNING_CODE))
  return { ok: false, reason: OLLAMA_NOT_RUNNING_CODE }
}

export function formatOllamaGenerationRetryLog(): string {
  return 'ollamaGenerationRetry=1'
}

/** Fast recheck after generation connection loss (one pass per URL). */
export async function quickOllamaHealthRecheck(opts?: {
  probe?: (baseUrl: string) => Promise<OllamaTagsProbeResult>
}): Promise<{ ok: true; resolvedUrl: string } | { ok: false }> {
  const probe = opts?.probe ?? probeOllamaTagsAtBase
  for (const base of OLLAMA_HEALTH_BASE_URLS) {
    const result = await probe(base)
    if (result.ok) {
      return { ok: true, resolvedUrl: normalizeOllamaUrl(base) }
    }
  }
  return { ok: false }
}

export interface OllamaGenerationRunContext {
  providerHealthPassed: boolean
  connectionUnstable?: boolean
}

export class OllamaUnstableConnectionError extends Error {
  readonly code = OLLAMA_UNSTABLE_CODE

  constructor(message = OLLAMA_UNSTABLE_AFTER_HEALTH_MESSAGE) {
    super(message)
    this.name = 'OllamaUnstableConnectionError'
  }
}

/**
 * Run Ollama generation after health preflight passed.
 * On connection loss: wait, recheck health, retry once; never surface ollama_not_running.
 */
export async function runOllamaGenerationAfterHealth<T>(
  invokeFetch: () => Promise<T>,
  opts: {
    onLog?: (line: string) => void
    ctx: OllamaGenerationRunContext
    recheckHealth?: () => Promise<{ ok: boolean }>
    sleep?: (ms: number) => Promise<void>
    retryDelayMs?: number
  }
): Promise<T> {
  const log = opts.onLog ?? (() => {})
  if (!opts.ctx.providerHealthPassed) {
    return invokeFetch()
  }

  log(OLLAMA_GENERATION_STARTED_LOG)

  const handleConnectionLoss = async (): Promise<T> => {
    log(OLLAMA_GENERATION_CONNECTION_LOST_LOG)
    const delayMs = opts.retryDelayMs ?? OLLAMA_GENERATION_CONNECTION_RETRY_MS
    const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
    await sleep(delayMs)

    log(OLLAMA_HEALTH_RECHECK_STARTED_LOG)
    const recheck = opts.recheckHealth ?? (() => quickOllamaHealthRecheck())
    const health = await recheck()
    if (!health.ok) {
      log(OLLAMA_HEALTH_RECHECK_FAILED_LOG)
      throw new OllamaUnstableConnectionError()
    }
    log(OLLAMA_HEALTH_RECHECK_PASSED_LOG)
    log(formatOllamaGenerationRetryLog())
    return invokeFetch()
  }

  try {
    return await invokeFetch()
  } catch (err) {
    if (!isOllamaConnectionLostError(err)) {
      throw err
    }
    try {
      return await handleConnectionLoss()
    } catch (retryErr) {
      if (isOllamaConnectionLostError(retryErr)) {
        log(OLLAMA_HEALTH_RECHECK_FAILED_LOG)
        throw new OllamaUnstableConnectionError()
      }
      throw retryErr
    }
  }
}

export function isOllamaConnectionLostError(error: unknown): boolean {
  if (isOllamaUnstableConnectionError(error)) return true
  const msg = error instanceof Error ? error.message : String(error)
  const m = msg.toLowerCase()
  return (
    m.includes('econnrefused') ||
    m.includes('econnreset') ||
    m.includes('connection refused') ||
    m.includes('connection reset') ||
    m.includes('network error') ||
    m.includes('failed to fetch') ||
    m.includes('socket hang up') ||
    m.includes('ollama is not running') ||
    m.includes('cannot connect to ollama')
  )
}

export function isOllamaUnstableConnectionError(error: unknown): boolean {
  return (
    error instanceof OllamaUnstableConnectionError ||
    (error instanceof Error && error.message.includes(OLLAMA_UNSTABLE_CODE))
  )
}
