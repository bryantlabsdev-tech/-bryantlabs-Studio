import { GROQ_API_BASE, resolveGroqModel } from '@/lib/ai/groq-settings'
import type { AppSettings } from '@/types'

export interface GroqConnectionTestSuccess {
  ok: true
  message: 'Groq connection verified'
  requestedModel: string
  returnedModel: string
  content: string
  responseTimeMs: number
}

export interface GroqConnectionTestFailure {
  ok: false
  requestedModel: string
  responseTimeMs: number
  httpStatus?: number
  error: string
  providerResponse: string
}

export type GroqConnectionTestResult =
  | GroqConnectionTestSuccess
  | GroqConnectionTestFailure

export function normalizeGroqProviderResponse(
  status: number,
  bodyText: string
): { error: string; providerResponse: string } {
  const trimmed = bodyText.trim()
  if (!trimmed) {
    return {
      error: `Groq HTTP ${status}`,
      providerResponse: `HTTP ${status} (empty body)`,
    }
  }

  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string | number; type?: string }
      message?: string
    }
    const errObj = json.error
    const message = errObj?.message ?? json.message
    const code = errObj?.code ?? errObj?.type
    const parts: string[] = []
    if (status) parts.push(`HTTP ${status}`)
    if (code != null && code !== '') parts.push(`code=${String(code)}`)
    if (message) parts.push(message)
    const error = parts.length ? parts.join(' — ') : `Groq HTTP ${status}`
    return {
      error,
      providerResponse: JSON.stringify(json, null, 2),
    }
  } catch {
    return {
      error: `Groq HTTP ${status}: ${trimmed.slice(0, 500)}`,
      providerResponse: trimmed.slice(0, 4000),
    }
  }
}

/**
 * Standalone Groq ping — does not touch agent runtime.
 */
export async function testGroqConnection(
  apiKey: string,
  model: string
): Promise<GroqConnectionTestResult> {
  const key = apiKey.trim()
  const requestedModel = model.trim() || 'llama-3.3-70b-versatile'
  const started = performance.now()

  if (!key) {
    return {
      ok: false,
      requestedModel,
      responseTimeMs: Math.round(performance.now() - started),
      error: 'Groq API key missing',
      providerResponse: 'No API key provided.',
    }
  }

  let response: Response
  try {
    response = await fetch(GROQ_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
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
    const detail = err instanceof Error ? err.message : 'Network request failed'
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
    const { error, providerResponse } = normalizeGroqProviderResponse(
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
    json = JSON.parse(bodyText)
  } catch {
    return {
      ok: false,
      requestedModel,
      responseTimeMs,
      httpStatus: response.status,
      error: 'Groq returned non-JSON response',
      providerResponse: bodyText.slice(0, 4000),
    }
  }

  const d = json as {
    model?: string
    choices?: Array<{ message?: { content?: string } }>
  }

  return {
    ok: true,
    message: 'Groq connection verified',
    requestedModel,
    returnedModel: d.model?.trim() || requestedModel,
    content: d.choices?.[0]?.message?.content?.trim() || '(empty content)',
    responseTimeMs,
  }
}

export function testGroqConnectionFromSettings(
  settings: AppSettings,
  modelOverride?: string
): Promise<GroqConnectionTestResult> {
  return testGroqConnection(
    settings.groqApiKey ?? '',
    modelOverride ?? resolveGroqModel(settings)
  )
}
