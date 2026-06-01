import type { AppSettings } from '@/types'
import { AIError } from '@/lib/ai/errors'
import {
  isCloudRateLimitResponse,
  resolveCloudRetrySeconds,
  throwCloudRateLimitError,
} from '@/lib/ai/cloud-rate-limit'
import { isGroqModelUnavailableMessage } from '@/lib/ai/groq-errors'
import {
  GROQ_API_BASE,
  hasGroqApiKey,
  resolveGroqModel,
} from '@/lib/ai/groq-settings'
import type { AIProvider } from '@/lib/ai/providers/types'
import type {
  AIProviderResolution,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'

function resolveGroqTemperature(settings: AppSettings, override?: number): number {
  if (override !== undefined) return override
  const t = settings.groqTemperature ?? 0.2
  return Math.min(2, Math.max(0, t))
}

function classifyGroqHttpError(status: number, message: string): AIError['code'] {
  const lower = message.toLowerCase()
  if (status === 401 || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'GROQ_INVALID_KEY'
  }
  if (
    status === 402 ||
    status === 413 ||
    lower.includes('quota') ||
    lower.includes('insufficient') ||
    lower.includes('limit exceeded') ||
    lower.includes('tokens per day')
  ) {
    return 'GROQ_QUOTA_EXCEEDED'
  }
  if (isCloudRateLimitResponse(status, message)) {
    return 'GROQ_RATE_LIMIT'
  }
  if (isGroqModelUnavailableMessage(message)) {
    return 'GROQ_MODEL_UNAVAILABLE'
  }
  if (status === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return 'GROQ_UNAVAILABLE'
  }
  return 'API'
}

async function readGroqErrorDetail(response: Response): Promise<string> {
  let detail = `Groq HTTP ${response.status}`
  try {
    const json = (await response.json()) as {
      error?: { message?: string; code?: string; type?: string }
      message?: string
    }
    detail = json.error?.message ?? json.message ?? detail
  } catch {
    /* ignore */
  }
  return detail
}

async function groqChat(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  onDelta: (text: string) => void,
  options?: StreamOptions
): Promise<{ text: string; model: string }> {
  const apiKey = settings.groqApiKey?.trim()
  if (!apiKey) {
    throw new AIError(
      'Groq API key missing. Add your key in Settings → Groq.',
      'GROQ_OFFLINE'
    )
  }

  const model = resolveGroqModel(settings, options?.model)
  let response: Response
  try {
    response = await fetch(GROQ_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        temperature: resolveGroqTemperature(settings, options?.temperature),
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
      'Could not reach Groq API. Check your network connection.',
      'NETWORK'
    )
  }

  if (!response.ok) {
    const detail = await readGroqErrorDetail(response)
    const code = classifyGroqHttpError(response.status, detail)
    if (code === 'GROQ_RATE_LIMIT') {
      const retryAfter = resolveCloudRetrySeconds(
        detail,
        response.headers.get('Retry-After')
      )
      throwCloudRateLimitError('groq', detail, retryAfter)
    }
    throw new AIError(detail, code)
  }

  if (!response.body) {
    throw new AIError('Groq returned an empty response body.', 'API')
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
          throw new AIError(json.error.message, 'API')
        }
        const chunk = json.choices?.[0]?.delta?.content ?? ''
        if (chunk) {
          text += chunk
          onDelta(chunk)
        }
      } catch (err) {
        if (err instanceof AIError) throw err
      }
    }
  }

  return { text, model }
}

export const groqProvider: AIProvider = {
  id: 'groq',

  async streamChatCompletion(settings, messages, onDelta, options) {
    if (!hasGroqApiKey(settings)) {
      throw new AIError('Groq API key missing. Add your key in Settings.', 'GROQ_OFFLINE')
    }

    const { text, model } = await groqChat(settings, messages, onDelta, options)

    const resolution: AIProviderResolution = {
      providerId: 'groq',
      cloudBoost: true,
      model,
      reasons: ['groq_cloud'],
    }

    return { text, resolution }
  },
}
