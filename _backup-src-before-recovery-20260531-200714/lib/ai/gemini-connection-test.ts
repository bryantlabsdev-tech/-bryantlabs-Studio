import { DEFAULT_GEMINI_MODEL } from '@/lib/ai/settings'
import { isCloudRateLimitResponse } from '@/lib/ai/cloud-rate-limit'
import type { ProviderHealthState } from '@/lib/ai/provider-status'

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'

export type GeminiConnectionTestUiKind =
  | 'success'
  | 'auth'
  | 'model_unavailable'
  | 'rate_limited'
  | 'network'
  | 'provider_error'

export interface GeminiConnectionTestSuccess {
  ok: true
  message: 'Gemini connection verified'
  uiKind: 'success'
  requestedModel: string
  returnedModel: string
  content: string
  responseTimeMs: number
}

export interface GeminiConnectionTestFailure {
  ok: false
  uiKind: Exclude<GeminiConnectionTestUiKind, 'success'>
  requestedModel: string
  responseTimeMs: number
  httpStatus?: number
  error: string
  providerResponse: string
}

export type GeminiConnectionTestResult =
  | GeminiConnectionTestSuccess
  | GeminiConnectionTestFailure

export function geminiConnectionInlineLabel(kind: GeminiConnectionTestUiKind): string {
  switch (kind) {
    case 'success':
      return 'Gemini connected'
    case 'auth':
      return 'Invalid API key'
    case 'model_unavailable':
      return 'Model not available'
    case 'rate_limited':
      return 'Gemini rate limited'
    case 'network':
      return 'Gemini offline'
    default:
      return 'Gemini connection failed'
  }
}

export function geminiTestUiKindToHealthState(
  kind: GeminiConnectionTestUiKind
): ProviderHealthState {
  switch (kind) {
    case 'success':
      return 'online'
    case 'auth':
      return 'auth_issue'
    case 'rate_limited':
      return 'rate_limited'
    case 'network':
      return 'offline'
    case 'model_unavailable':
    case 'provider_error':
      return 'offline'
  }
}

export function classifyGeminiConnectionFailure(
  httpStatus: number | undefined,
  message: string
): Exclude<GeminiConnectionTestUiKind, 'success'> {
  const lower = message.toLowerCase()
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    lower.includes('api key') ||
    lower.includes('api_key') ||
    lower.includes('invalid key') ||
    lower.includes('permission denied') ||
    lower.includes('unauthenticated')
  ) {
    return 'auth'
  }
  if (
    httpStatus === 404 ||
    lower.includes('not found') ||
    lower.includes('not_found') ||
    (lower.includes('model') && lower.includes('invalid'))
  ) {
    return 'model_unavailable'
  }
  if (httpStatus != null && isCloudRateLimitResponse(httpStatus, message)) {
    return 'rate_limited'
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('could not reach')
  ) {
    return 'network'
  }
  return 'provider_error'
}

export function normalizeGeminiProviderResponse(
  status: number,
  bodyText: string
): { error: string; providerResponse: string; uiKind: Exclude<GeminiConnectionTestUiKind, 'success'> } {
  const trimmed = bodyText.trim()
  if (!trimmed) {
    const uiKind = classifyGeminiConnectionFailure(status, `HTTP ${status}`)
    return {
      error: `Gemini HTTP ${status}`,
      providerResponse: `HTTP ${status} (empty body)`,
      uiKind,
    }
  }
  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; code?: number; status?: string }
      message?: string
    }
    const message = json.error?.message ?? json.message ?? `Gemini HTTP ${status}`
    const uiKind = classifyGeminiConnectionFailure(status, message)
    return {
      error: message,
      providerResponse: JSON.stringify(json, null, 2),
      uiKind,
    }
  } catch {
    const uiKind = classifyGeminiConnectionFailure(status, trimmed)
    return {
      error: `Gemini HTTP ${status}: ${trimmed.slice(0, 500)}`,
      providerResponse: trimmed.slice(0, 4000),
      uiKind,
    }
  }
}

/**
 * Minimal Gemini ping — single generateContent call, tiny output cap.
 */
export async function testGeminiConnection(
  apiKey: string,
  model: string
): Promise<GeminiConnectionTestResult> {
  const key = apiKey.trim()
  const requestedModel = model.trim() || DEFAULT_GEMINI_MODEL
  const started = performance.now()

  if (!key) {
    return {
      ok: false,
      uiKind: 'auth',
      requestedModel,
      responseTimeMs: Math.round(performance.now() - started),
      error: 'Gemini API key missing',
      providerResponse: 'No API key provided.',
    }
  }

  const url = `${GEMINI_BASE}/models/${encodeURIComponent(requestedModel)}:generateContent`

  let response: Response
  try {
    const controller = new AbortController()
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 20_000)
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 8,
        },
      }),
      signal: controller.signal,
    })
    globalThis.clearTimeout(timeoutId)
  } catch (err) {
    const responseTimeMs = Math.round(performance.now() - started)
    const msg = err instanceof Error ? err.message : String(err)
    const uiKind =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'network'
        : classifyGeminiConnectionFailure(undefined, msg)
    return {
      ok: false,
      uiKind,
      requestedModel,
      responseTimeMs,
      error: uiKind === 'network' ? 'Could not reach Gemini API' : msg,
      providerResponse: msg.slice(0, 4000),
    }
  }

  const responseTimeMs = Math.round(performance.now() - started)
  const bodyText = await response.text()

  if (!response.ok) {
    const { error, providerResponse, uiKind } = normalizeGeminiProviderResponse(
      response.status,
      bodyText
    )
    return {
      ok: false,
      uiKind,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error,
      providerResponse,
    }
  }

  let json: unknown
  try {
    json = JSON.parse(bodyText)
  } catch {
    return {
      ok: false,
      uiKind: 'provider_error',
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error: 'Gemini returned non-JSON response',
      providerResponse: bodyText.slice(0, 4000),
    }
  }

  const d = json as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    modelVersion?: string
    error?: { message?: string }
  }
  if (d.error?.message) {
    const uiKind = classifyGeminiConnectionFailure(response.status, d.error.message)
    return {
      ok: false,
      uiKind,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error: d.error.message,
      providerResponse: JSON.stringify(d.error, null, 2),
    }
  }

  const parts = d.candidates?.[0]?.content?.parts ?? []
  const content = parts.map((p) => p.text ?? '').join('').trim()

  return {
    ok: true,
    message: 'Gemini connection verified',
    uiKind: 'success',
    requestedModel,
    returnedModel: d.modelVersion?.trim() || requestedModel,
    content: content || '(empty content)',
    responseTimeMs,
  }
}

export function geminiConnectionTestToStatusSnapshot(
  result: GeminiConnectionTestResult
): { state: ProviderHealthState; statusText: string; testedAt: number } {
  const uiKind = result.ok ? 'success' : result.uiKind
  return {
    state: geminiTestUiKindToHealthState(uiKind),
    statusText:
      uiKind === 'success'
        ? 'Gemini online'
        : geminiConnectionInlineLabel(uiKind),
    testedAt: Date.now(),
  }
}
