/** Per-file cloud broad-UI generation timeout (never hang indefinitely). */
export const DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS = 45_000

export const CLOUD_GENERATION_TIMEOUT_CODE = 'cloud_generation_timeout'
export const CLOUD_GENERATION_FAILED_CODE = 'cloud_generation_failed'

export class CloudDirectGenTimeoutError extends Error {
  readonly code = CLOUD_GENERATION_TIMEOUT_CODE
  readonly path: string
  readonly provider: string
  readonly elapsedMs: number

  constructor(path: string, provider: string, elapsedMs: number) {
    super(CLOUD_GENERATION_TIMEOUT_CODE)
    this.name = 'CloudDirectGenTimeoutError'
    this.path = path
    this.provider = provider
    this.elapsedMs = elapsedMs
  }
}

export function formatCloudTimeoutTimerStartedLog(
  path: string,
  provider: string,
  timeoutMs: number
): string {
  return (
    `[broad-ui-direct] cloud_timeout_timer_started file=${path} provider=${provider} ` +
    `timeoutMs=${timeoutMs}`
  )
}

export function formatCloudTimeoutLog(
  path: string,
  provider: string,
  elapsedMs: number
): string {
  return `[broad-ui-direct] cloud_timeout file=${path} provider=${provider} elapsedMs=${elapsedMs}`
}

export function formatCloudFallbackLocalLog(path: string): string {
  return `[broad-ui-direct] cloud_fallback_local file=${path}`
}

export function isCloudDirectGenTimeoutError(error: unknown): boolean {
  if (error instanceof CloudDirectGenTimeoutError) return true
  if (error instanceof Error) {
    return (
      error.message === CLOUD_GENERATION_TIMEOUT_CODE ||
      error.name === 'CloudDirectGenTimeoutError'
    )
  }
  return false
}

export function formatCloudGenerationFailedDetail(opts: {
  path: string
  provider: string
  reason: string
  elapsedMs?: number
}): string {
  const elapsed =
    opts.elapsedMs != null ? ` elapsedMs=${opts.elapsedMs}` : ''
  return (
    `${CLOUD_GENERATION_FAILED_CODE} file=${opts.path} provider=${opts.provider}` +
    `${elapsed} reason="${opts.reason.replace(/"/g, "'")}"`
  )
}

function createTimeoutAbortSignal(timeoutMs: number): {
  signal: AbortSignal
  dispose: () => void
} {
  if (typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(timeoutMs), dispose: () => {} }
  }
  const controller = new AbortController()
  const handle = setTimeout(() => controller.abort(), timeoutMs)
  return {
    signal: controller.signal,
    dispose: () => clearTimeout(handle),
  }
}

function linkAbortSignals(target: AbortController, source: AbortSignal): void {
  if (source.aborted) {
    target.abort(source.reason)
    return
  }
  source.addEventListener('abort', () => target.abort(source.reason), { once: true })
}

/**
 * Race an async invoke against a hard timeout (cloud direct file generation).
 * Aborts the linked signal on timeout so in-flight fetch can unwind.
 */
export async function invokeWithCloudFileTimeout<T>(
  invoke: (ctx: { signal: AbortSignal }) => Promise<T>,
  opts: {
    path: string
    provider: string
    timeoutMs?: number
    onTimerStarted?: (timeoutMs: number) => void
    onTimeout?: (elapsedMs: number) => void
    /** Aborts invoke when local fallback starts or a prior timeout disabled cloud. */
    externalAbort?: AbortSignal
  }
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS
  const started = Date.now()
  opts.onTimerStarted?.(timeoutMs)

  const { signal: timeoutSignal, dispose: disposeTimeoutSignal } =
    createTimeoutAbortSignal(timeoutMs)

  const invokeController = new AbortController()
  linkAbortSignals(invokeController, timeoutSignal)
  if (opts.externalAbort) {
    linkAbortSignals(invokeController, opts.externalAbort)
  }

  let timerBackup: ReturnType<typeof setTimeout> | undefined

  const timeoutFailure = new Promise<never>((_, reject) => {
    const fail = (elapsedMs: number) => {
      invokeController.abort()
      opts.onTimeout?.(elapsedMs)
      reject(new CloudDirectGenTimeoutError(opts.path, opts.provider, elapsedMs))
    }

    const onAbort = () => {
      disposeTimeoutSignal()
      fail(Math.max(0, Date.now() - started))
    }

    if (timeoutSignal.aborted) {
      onAbort()
      return
    }
    timeoutSignal.addEventListener('abort', onAbort, { once: true })

    timerBackup = setTimeout(() => {
      if (!invokeController.signal.aborted) {
        invokeController.abort()
      }
      disposeTimeoutSignal()
      fail(Math.max(timeoutMs, Date.now() - started))
    }, timeoutMs)
  })

  try {
    return await Promise.race([
      invoke({ signal: invokeController.signal }),
      timeoutFailure,
    ])
  } finally {
    if (timerBackup) clearTimeout(timerBackup)
    disposeTimeoutSignal()
  }
}
