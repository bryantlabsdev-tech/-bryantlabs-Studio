import {
  ANTHROPIC_API_BASE,
  DEFAULT_ANTHROPIC_MODEL,
  normalizeAnthropicModelId,
  suggestClosestAnthropicModel,
} from '@/lib/ai/anthropic-settings'

export interface AnthropicConnectionTestSuccess {
  ok: true
  message: 'Anthropic connection verified'
  requestedModel: string
  returnedModel: string
  content: string
  responseTimeMs: number
}

export interface AnthropicConnectionTestFailure {
  ok: false
  requestedModel: string
  responseTimeMs: number
  httpStatus?: number
  error: string
  providerResponse: string
  diagnostics?: {
    requestStartedAt: string
    endpoint: string
    headers: Record<string, string>
    responseStatus?: number
    parsedErrorBody?: string
    networkFailureReason?: string
    timeoutReason?: string
    retryAttempted?: boolean
  }
}

export type AnthropicConnectionTestResult =
  | AnthropicConnectionTestSuccess
  | AnthropicConnectionTestFailure

export function normalizeAnthropicProviderResponse(
  status: number,
  bodyText: string
): { error: string; providerResponse: string } {
  const trimmed = bodyText.trim()
  if (!trimmed) {
    return {
      error: `Anthropic HTTP ${status}`,
      providerResponse: `HTTP ${status} (empty body)`,
    }
  }
  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; type?: string }
      message?: string
      type?: string
    }
    const message = json.error?.message ?? json.message
    const type = json.error?.type ?? json.type
    if (status === 404 && type === 'not_found_error') {
      return {
        error: 'Invalid Anthropic model ID — choose another model',
        providerResponse: JSON.stringify(json, null, 2),
      }
    }
    const parts: string[] = []
    if (status) parts.push(`HTTP ${status}`)
    if (type) parts.push(`type=${type}`)
    if (message) parts.push(message)
    return {
      error: parts.length ? parts.join(' — ') : `Anthropic HTTP ${status}`,
      providerResponse: JSON.stringify(json, null, 2),
    }
  } catch {
    return {
      error: `Anthropic HTTP ${status}: ${trimmed.slice(0, 500)}`,
      providerResponse: trimmed.slice(0, 4000),
    }
  }
}

export async function testAnthropicConnection(
  apiKey: string,
  model: string,
  options?: { autoFallbackModel?: boolean }
): Promise<AnthropicConnectionTestResult> {
  const key = apiKey.trim()
  const requestedModel = normalizeAnthropicModelId(model.trim() || DEFAULT_ANTHROPIC_MODEL)
  const started = performance.now()
  const requestStartedAt = new Date().toISOString()
  const endpoint = ANTHROPIC_API_BASE
  const safeHeaders = {
    'x-api-key': key ? '[REDACTED]' : '',
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true',
  }
  if (!key) {
    return {
      ok: false,
      requestedModel,
      responseTimeMs: Math.round(performance.now() - started),
      error: 'Anthropic API key missing',
      providerResponse: 'No API key provided.',
      diagnostics: {
        requestStartedAt,
        endpoint,
        headers: safeHeaders,
      },
    }
  }

  async function runRequest(signal: AbortSignal, modelId: string): Promise<Response> {
    return fetch(ANTHROPIC_API_BASE, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: modelId,
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      }),
      signal,
    })
  }

  function classifyNetworkFailure(err: unknown): {
    reason: string
    timeoutReason?: string
  } {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { reason: 'request aborted', timeoutReason: 'Request timed out or was cancelled.' }
    }
    const msg = err instanceof Error ? err.message : String(err)
    const lower = msg.toLowerCase()
    if (lower.includes('failed to fetch')) {
      return {
        reason: 'fetch failed before HTTP response (possible CORS/TLS/DNS/network block)',
      }
    }
    if (lower.includes('network')) return { reason: 'network failure' }
    if (lower.includes('tls') || lower.includes('certificate')) return { reason: 'tls failure' }
    if (lower.includes('cors')) return { reason: 'cors blocked' }
    if (lower.includes('dns') || lower.includes('ename')) return { reason: 'dns resolution failed' }
    return { reason: msg || 'unknown network failure' }
  }

  let response: Response | null = null
  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController()
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 20_000)
    try {
      response = await runRequest(controller.signal, requestedModel)
      globalThis.clearTimeout(timeoutId)
      break
    } catch (err) {
      globalThis.clearTimeout(timeoutId)
      lastError = err
      if (attempt === 1) break
    }
  }

  if (!response) {
    const responseTimeMs = Math.round(performance.now() - started)
    const classified = classifyNetworkFailure(lastError)
    const raw = lastError instanceof Error ? `${lastError.name}: ${lastError.message}` : String(lastError)
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      error: `Network — ${classified.reason}`,
      providerResponse: raw,
      diagnostics: {
        requestStartedAt,
        endpoint,
        headers: safeHeaders,
        networkFailureReason: classified.reason,
        timeoutReason: classified.timeoutReason,
        retryAttempted: true,
      },
    }
  }

  const responseTimeMs = Math.round(performance.now() - started)
  let bodyText = await response.text()
  let effectiveModel = requestedModel
  if (!response.ok) {
    const parsed = (() => {
      try {
        return JSON.parse(bodyText) as { error?: { type?: string; message?: string } }
      } catch {
        return null
      }
    })()
    const notFoundModel =
      response.status === 404 && parsed?.error?.type === 'not_found_error'
    if (notFoundModel && options?.autoFallbackModel) {
      const fallbackModel = suggestClosestAnthropicModel(requestedModel)
      if (fallbackModel !== requestedModel) {
        const controller = new AbortController()
        const timeoutId = globalThis.setTimeout(() => controller.abort(), 20_000)
        try {
          const retry = await runRequest(controller.signal, fallbackModel)
          bodyText = await retry.text()
          if (retry.ok) {
            let retryJson: unknown
            try {
              retryJson = JSON.parse(bodyText)
            } catch {
              retryJson = null
            }
            const d = (retryJson ?? {}) as {
              model?: string
              content?: Array<{ type?: string; text?: string }>
            }
            const content = (d.content ?? [])
              .filter((c) => c.type === 'text')
              .map((c) => c.text ?? '')
              .join('')
              .trim()
            return {
              ok: true,
              message: 'Anthropic connection verified',
              requestedModel,
              returnedModel: d.model?.trim() || fallbackModel,
              content: content || '(empty content)',
              responseTimeMs: Math.round(performance.now() - started),
            }
          }
          response = retry
          effectiveModel = fallbackModel
        } catch {
          // keep original error below
        } finally {
          globalThis.clearTimeout(timeoutId)
        }
      }
    }
    const { error, providerResponse } = normalizeAnthropicProviderResponse(
      response.status,
      bodyText
    )
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error,
      providerResponse,
      diagnostics: {
        requestStartedAt,
        endpoint,
        headers: safeHeaders,
        responseStatus: response.status,
        parsedErrorBody: providerResponse,
        networkFailureReason:
          error === 'Invalid Anthropic model ID — choose another model'
            ? `Suggested model: ${suggestClosestAnthropicModel(effectiveModel)}`
            : undefined,
        retryAttempted: false,
      },
    }
  }

  let json: unknown
  try {
    json = JSON.parse(bodyText)
  } catch {
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error: 'Anthropic returned non-JSON response',
      providerResponse: bodyText.slice(0, 4000),
      diagnostics: {
        requestStartedAt,
        endpoint,
        headers: safeHeaders,
        responseStatus: response.status,
        retryAttempted: false,
      },
    }
  }

  const d = json as {
    model?: string
    content?: Array<{ type?: string; text?: string }>
  }
  const content = (d.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('')
    .trim()

  return {
    ok: true,
    message: 'Anthropic connection verified',
    requestedModel,
    returnedModel: d.model?.trim() || requestedModel,
    content: content || '(empty content)',
    responseTimeMs,
  }
}
