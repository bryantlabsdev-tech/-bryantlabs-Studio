import { OPENROUTER_API_BASE } from '@/lib/ai/openrouter-settings'

export const OPENROUTER_CONNECTION_TEST_MODEL = 'openrouter/auto'

export interface OpenRouterConnectionTestSuccess {
  ok: true
  message: 'OpenRouter connection verified'
  requestedModel: string
  returnedModel: string
  content: string
  responseTimeMs: number
}

export interface OpenRouterConnectionTestFailure {
  ok: false
  requestedModel: string
  responseTimeMs: number
  httpStatus?: number
  error: string
  providerResponse: string
}

export type OpenRouterConnectionTestResult =
  | OpenRouterConnectionTestSuccess
  | OpenRouterConnectionTestFailure

export function normalizeOpenRouterProviderResponse(
  status: number,
  bodyText: string
): { error: string; providerResponse: string } {
  const trimmed = bodyText.trim()
  if (!trimmed) {
    return {
      error: `OpenRouter HTTP ${status}`,
      providerResponse: `HTTP ${status} (empty body)`,
    }
  }

  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string | number; metadata?: unknown }
      message?: string
    }
    const errObj = json.error
    const message = errObj?.message ?? json.message
    const code = errObj?.code
    const parts: string[] = []
    if (status) parts.push(`HTTP ${status}`)
    if (code != null && code !== '') parts.push(`code=${String(code)}`)
    if (message) parts.push(message)
    const error = parts.length ? parts.join(' — ') : `OpenRouter HTTP ${status}`
    return {
      error,
      providerResponse: JSON.stringify(json, null, 2),
    }
  } catch {
    return {
      error: `OpenRouter HTTP ${status}: ${trimmed.slice(0, 500)}`,
      providerResponse: trimmed.slice(0, 4000),
    }
  }
}

function extractCompletionModel(data: unknown): string {
  const d = data as {
    model?: string
    choices?: Array<{ message?: { content?: string } }>
  }
  return d.model?.trim() ?? ''
}

function extractCompletionContent(data: unknown): string {
  const d = data as {
    choices?: Array<{ message?: { content?: string } }>
  }
  return d.choices?.[0]?.message?.content?.trim() ?? ''
}

/**
 * Standalone OpenRouter ping — does not touch agent runtime or routing.
 */
export async function testOpenRouterConnection(
  apiKey: string
): Promise<OpenRouterConnectionTestResult> {
  const key = apiKey.trim()
  const requestedModel = OPENROUTER_CONNECTION_TEST_MODEL
  const started = performance.now()

  if (!key) {
    return {
      ok: false,
      requestedModel,
      responseTimeMs: Math.round(performance.now() - started),
      error: 'OpenRouter API key missing',
      providerResponse: 'No API key provided.',
    }
  }

  let response: Response
  try {
    response = await fetch(OPENROUTER_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'HTTP-Referer': 'https://bryantlabs.local',
        'X-Title': 'BLAI',
      },
      body: JSON.stringify({
        model: requestedModel,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        max_tokens: 5,
        stream: false,
      }),
    })
  } catch (err) {
    const responseTimeMs = Math.round(performance.now() - started)
    const detail =
      err instanceof Error ? err.message : 'Network request failed'
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      error: `Network — ${detail}`,
      providerResponse: detail,
    }
  }

  const responseTimeMs = Math.round(performance.now() - started)
  const bodyText = await response.text()

  if (!response.ok) {
    const { error, providerResponse } = normalizeOpenRouterProviderResponse(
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
    }
  }

  let json: unknown
  try {
    json = JSON.parse(bodyText) as unknown
  } catch {
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error: 'OpenRouter returned non-JSON response',
      providerResponse: bodyText.slice(0, 4000),
    }
  }

  const returnedModel = extractCompletionModel(json) || requestedModel
  const content = extractCompletionContent(json)

  return {
    ok: true,
    message: 'OpenRouter connection verified',
    requestedModel,
    returnedModel,
    content: content || '(empty content)',
    responseTimeMs,
  }
}
