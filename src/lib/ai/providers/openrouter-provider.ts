import type { AppSettings } from '@/types'
import { AIError } from '@/lib/ai/errors'
import {
  isCloudRateLimitResponse,
  resolveCloudRetrySeconds,
  throwCloudRateLimitError,
} from '@/lib/ai/cloud-rate-limit'
import {
  isOpenRouterNoEndpointsMessage,
  throwOpenRouterModelUnavailable,
} from '@/lib/ai/openrouter-errors'
import {
  hasOpenRouterApiKey,
  OPENROUTER_API_BASE,
  resolveOpenRouterModel,
} from '@/lib/ai/openrouter-settings'
import type { AIProvider } from '@/lib/ai/providers/types'
import type {
  AIProviderResolution,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'

function resolveOpenRouterTemperature(settings: AppSettings, override?: number): number {
  if (override !== undefined) return override
  const t = settings.openrouterTemperature ?? 0.2
  return Math.min(2, Math.max(0, t))
}

function classifyOpenRouterHttpError(
  status: number,
  message: string
): AIError['code'] {
  const lower = message.toLowerCase()
  if (status === 401 || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'OPENROUTER_INVALID_KEY'
  }
  if (status === 402 || lower.includes('insufficient') || lower.includes('no credits')) {
    return 'OPENROUTER_NO_CREDITS'
  }
  if (isCloudRateLimitResponse(status, message)) {
    return 'OPENROUTER_RATE_LIMIT'
  }
  if (isOpenRouterNoEndpointsMessage(message)) {
    return 'OPENROUTER_MODEL_UNAVAILABLE'
  }
  if (status === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return 'OPENROUTER_UNAVAILABLE'
  }
  return 'API'
}

async function readOpenRouterErrorDetail(response: Response): Promise<string> {
  let detail = `OpenRouter HTTP ${response.status}`
  try {
    const json = (await response.json()) as {
      error?: { message?: string; code?: string }
      message?: string
    }
    detail = json.error?.message ?? json.message ?? detail
  } catch {
    /* ignore */
  }
  return detail
}

async function openrouterChat(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  onDelta: (text: string) => void,
  options?: StreamOptions
): Promise<{ text: string; model: string }> {
  const apiKey = settings.openrouterApiKey?.trim()
  if (!apiKey) {
    throw new AIError(
      'OpenRouter API key missing. Add your key in Settings → OpenRouter.',
      'OPENROUTER_OFFLINE'
    )
  }

  const model = resolveOpenRouterModel(settings, options?.model)
  let response: Response
  try {
    response = await fetch(OPENROUTER_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://bryantlabs.local',
        'X-Title': 'BLAI',
      },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        temperature: resolveOpenRouterTemperature(settings, options?.temperature),
        ...(options?.format === 'json'
          ? { response_format: { type: 'json_object' } }
          : {}),
        ...(options?.numPredict != null ? { max_tokens: options.numPredict } : {}),
      }),
      signal: options?.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    if (err instanceof AIError) throw err
    throw new AIError(
      'Could not reach OpenRouter API. Check your network connection.',
      'NETWORK'
    )
  }

  if (!response.ok) {
    const detail = await readOpenRouterErrorDetail(response)
    const code = classifyOpenRouterHttpError(response.status, detail)
    if (code === 'OPENROUTER_RATE_LIMIT') {
      const retryAfter = resolveCloudRetrySeconds(
        detail,
        response.headers.get('Retry-After')
      )
      throwCloudRateLimitError('openrouter', detail, retryAfter)
    }
    if (code === 'OPENROUTER_MODEL_UNAVAILABLE') {
      throwOpenRouterModelUnavailable(detail)
    }
    throw new AIError(detail, code)
  }

  if (!response.body) {
    throw new AIError('OpenRouter returned an empty response body.', 'API')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>
          error?: { message?: string }
        }
        if (json.error?.message) {
          if (isOpenRouterNoEndpointsMessage(json.error.message)) {
            throwOpenRouterModelUnavailable(json.error.message)
          }
          throw new AIError(json.error.message, 'API')
        }
        const chunk = json.choices?.[0]?.delta?.content ?? ''
        if (chunk) {
          text += chunk
          onDelta(chunk)
        }
      } catch (err) {
        if (err instanceof AIError) throw err
        /* ignore malformed SSE chunks */
      }
    }
  }

  return { text, model }
}

export const openrouterProvider: AIProvider = {
  id: 'openrouter',

  async streamChatCompletion(settings, messages, onDelta, options) {
    if (!hasOpenRouterApiKey(settings)) {
      throw new AIError(
        'OpenRouter API key missing. Add your key in Settings.',
        'OPENROUTER_OFFLINE'
      )
    }

    const { text, model } = await openrouterChat(settings, messages, onDelta, options)

    const resolution: AIProviderResolution = {
      providerId: 'openrouter',
      cloudBoost: true,
      model,
      reasons: ['openrouter_cloud'],
    }

    return { text, resolution }
  },
}
