import type { AppSettings } from '@/types'
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TEMPERATURE,
  hasGeminiApiKey,
} from '@/lib/ai/settings'
import type { AIProvider } from '@/lib/ai/providers/types'
import type {
  AICompleteResult,
  AIProviderResolution,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'
import { AIError } from '@/lib/ai/errors'
import {
  isCloudRateLimitResponse,
  resolveCloudRetrySeconds,
  throwCloudRateLimitError,
} from '@/lib/ai/cloud-rate-limit'

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'

function resolveGeminiModel(settings: AppSettings, override?: string): string {
  return (override ?? settings.geminiModel ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL
}

function resolveGeminiTemperature(settings: AppSettings, override?: number): number {
  if (override !== undefined) return override
  const t = settings.geminiTemperature ?? DEFAULT_GEMINI_TEMPERATURE
  return Math.min(2, Math.max(0, t))
}

function toGeminiContents(messages: ChatCompletionMessage[]): {
  systemInstruction?: { parts: Array<{ text: string }> }
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>
} {
  const systemParts: string[] = []
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = []

  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push(m.content)
      continue
    }
    const role = m.role === 'assistant' ? 'model' : 'user'
    const last = contents[contents.length - 1]
    if (last && last.role === role) {
      last.parts[0].text += `\n\n${m.content}`
    } else {
      contents.push({ role, parts: [{ text: m.content }] })
    }
  }

  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Continue.' }] })
  }

  return {
    ...(systemParts.length
      ? { systemInstruction: { parts: [{ text: systemParts.join('\n\n') }] } }
      : {}),
    contents,
  }
}

function extractGeminiText(data: unknown): string {
  const d = data as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> }
    }>
    error?: { message?: string }
  }
  if (d.error?.message) {
    throw new AIError(d.error.message, 'API')
  }
  const parts = d.candidates?.[0]?.content?.parts ?? []
  return parts.map((p) => p.text ?? '').join('')
}

async function geminiGenerate(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  options?: StreamOptions
): Promise<{ text: string; model: string }> {
  const apiKey = settings.geminiApiKey?.trim()
  if (!apiKey) {
    throw new AIError(
      'Gemini API key missing. Add your key in Settings → Gemini Cloud Boost.',
      'GEMINI_OFFLINE'
    )
  }

  const model = resolveGeminiModel(settings, options?.model)
  const { systemInstruction, contents } = toGeminiContents(messages)
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        ...(systemInstruction ? { systemInstruction } : {}),
        contents,
        generationConfig: {
          temperature: resolveGeminiTemperature(settings, options?.temperature),
          ...(options?.format === 'json'
            ? { responseMimeType: 'application/json' }
            : {}),
          ...(options?.numPredict != null ? { maxOutputTokens: options.numPredict } : {}),
        },
      }),
      signal: options?.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    if (err instanceof AIError) throw err
    throw new AIError(
      'Could not reach Gemini API. Check your network connection.',
      'NETWORK'
    )
  }

  if (!response.ok) {
    let detail = `Gemini HTTP ${response.status}`
    try {
      const json = (await response.json()) as { error?: { message?: string } }
      detail = json.error?.message ?? detail
    } catch {
      /* ignore */
    }
    if (isCloudRateLimitResponse(response.status, detail)) {
      const retryAfter = resolveCloudRetrySeconds(
        detail,
        response.headers.get('Retry-After')
      )
      throwCloudRateLimitError('gemini', detail, retryAfter)
    }
    throw new AIError(detail, 'API')
  }

  const json = await response.json()
  const text = extractGeminiText(json)
  return { text, model }
}

export const geminiProvider: AIProvider = {
  id: 'gemini',

  async streamChatCompletion(
    settings,
    messages,
    onDelta,
    options
  ): Promise<AICompleteResult> {
    if (!hasGeminiApiKey(settings)) {
      throw new AIError(
        'Gemini API key missing. Add your key in Settings.',
        'GEMINI_OFFLINE'
      )
    }

    const { text, model } = await geminiGenerate(settings, messages, options)
    if (text) onDelta(text)

    const resolution: AIProviderResolution = {
      providerId: 'gemini',
      cloudBoost: true,
      model,
      reasons: ['gemini_cloud_boost'],
    }

    return { text, resolution }
  },
}
