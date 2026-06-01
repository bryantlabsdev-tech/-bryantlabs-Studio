/** Per-file local (Ollama) broad-UI generation timeout. */
export const DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS = 90_000

export const LOCAL_GENERATION_TIMEOUT_CODE = 'local_generation_timeout'
export const LOCAL_GENERATION_FAILED_CODE = 'local_generation_failed'

export class LocalDirectGenTimeoutError extends Error {
  readonly code = LOCAL_GENERATION_TIMEOUT_CODE
  readonly path: string
  readonly provider: string
  readonly elapsedMs: number

  constructor(path: string, provider: string, elapsedMs: number) {
    super(LOCAL_GENERATION_TIMEOUT_CODE)
    this.name = 'LocalDirectGenTimeoutError'
    this.path = path
    this.provider = provider
    this.elapsedMs = elapsedMs
  }
}

export function formatLocalTimeoutTimerStartedLog(
  path: string,
  provider: string,
  timeoutMs: number
): string {
  return (
    `[broad-ui-direct] local_timeout_timer_started file=${path} provider=${provider} ` +
    `timeoutMs=${timeoutMs}`
  )
}

export function formatLocalTimeoutLog(
  path: string,
  provider: string,
  elapsedMs: number
): string {
  return `[broad-ui-direct] local_timeout file=${path} provider=${provider} elapsedMs=${elapsedMs}`
}

export function isLocalDirectGenTimeoutError(error: unknown): boolean {
  if (error instanceof LocalDirectGenTimeoutError) return true
  if (error instanceof Error) {
    return (
      error.message === LOCAL_GENERATION_TIMEOUT_CODE ||
      error.name === 'LocalDirectGenTimeoutError'
    )
  }
  return false
}

export function isLocalGenerationTimeoutReason(reason: string): boolean {
  return (
    reason === LOCAL_GENERATION_TIMEOUT_CODE ||
    reason.includes(LOCAL_GENERATION_TIMEOUT_CODE)
  )
}

export function formatLocalGenerationFailedDetail(opts: {
  path: string
  provider: string
  model: string
  reason: string
  elapsedMs?: number
}): string {
  const elapsed =
    opts.elapsedMs != null ? ` elapsedMs=${opts.elapsedMs}` : ''
  return (
    `${LOCAL_GENERATION_FAILED_CODE} file=${opts.path} provider=${opts.provider} ` +
    `model=${opts.model}${elapsed} reason="${opts.reason.replace(/"/g, "'")}"`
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

/** Race local Ollama invoke against a hard timeout (never hang on provider=ollama start). */
export async function invokeWithLocalFileTimeout<T>(
  invoke: (ctx: { signal: AbortSignal }) => Promise<T>,
  opts: {
    path: string
    provider: string
    timeoutMs?: number
    onTimeout?: (elapsedMs: number) => void
  }
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS
  const started = Date.now()

  const { signal: timeoutSignal, dispose: disposeTimeoutSignal } =
    createTimeoutAbortSignal(timeoutMs)

  const invokeController = new AbortController()
  linkAbortSignals(invokeController, timeoutSignal)

  let timerBackup: ReturnType<typeof setTimeout> | undefined

  const timeoutFailure = new Promise<never>((_, reject) => {
    const fail = (elapsedMs: number) => {
      invokeController.abort()
      opts.onTimeout?.(elapsedMs)
      reject(new LocalDirectGenTimeoutError(opts.path, opts.provider, elapsedMs))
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
