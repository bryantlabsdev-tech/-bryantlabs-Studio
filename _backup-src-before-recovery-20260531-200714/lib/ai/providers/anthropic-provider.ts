import type { AppSettings } from '@/types'
import { AIError } from '@/lib/ai/errors'
import {
  isCloudRateLimitResponse,
  resolveCloudRetrySeconds,
  throwCloudRateLimitError,
} from '@/lib/ai/cloud-rate-limit'
import {
  ANTHROPIC_API_BASE,
  DEFAULT_ANTHROPIC_TEMPERATURE,
  hasAnthropicApiKey,
  normalizeAnthropicModelId,
  resolveAnthropicModel,
  stripUnsupportedAnthropicParams,
  supportsAnthropicTemperature,
  suggestClosestAnthropicModel,
} from '@/lib/ai/anthropic-settings'
import type { AIProvider } from '@/lib/ai/providers/types'
import type {
  AIProviderResolution,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'
import { extractFirstJsonObject } from '@/lib/agent/json-extract'

type AnthropicMessage = {
  role: 'user' | 'assistant'
  content: string
}

function resolveAnthropicTemperature(settings: AppSettings, override?: number): number {
  if (override !== undefined) return override
  const t = settings.anthropicTemperature ?? DEFAULT_ANTHROPIC_TEMPERATURE
  return Math.min(2, Math.max(0, t))
}

function toAnthropicPayload(messages: ChatCompletionMessage[]): {
  system?: string
  messages: AnthropicMessage[]
} {
  const systemParts: string[] = []
  const out: AnthropicMessage[] = []

  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push(m.content)
      continue
    }
    const role: 'user' | 'assistant' = m.role === 'assistant' ? 'assistant' : 'user'
    const last = out[out.length - 1]
    if (last && last.role === role) {
      last.content += `\n\n${m.content}`
    } else {
      out.push({ role, content: m.content })
    }
  }

  if (out.length === 0) out.push({ role: 'user', content: 'Continue.' })

  return {
    ...(systemParts.length ? { system: systemParts.join('\n\n') } : {}),
    messages: out,
  }
}

function classifyAnthropicHttpError(status: number, message: string): AIError['code'] {
  const lower = message.toLowerCase()
  if (status === 401 || lower.includes('invalid x-api-key') || lower.includes('authentication')) {
    return 'ANTHROPIC_INVALID_KEY'
  }
  if (
    status === 403 ||
    lower.includes('credit') ||
    lower.includes('billing') ||
    lower.includes('quota')
  ) {
    return 'ANTHROPIC_QUOTA_EXCEEDED'
  }
  if (isCloudRateLimitResponse(status, message)) {
    return 'ANTHROPIC_RATE_LIMIT'
  }
  if (
    (status === 400 || status === 404) &&
    (lower.includes('model') || lower.includes('not found') || lower.includes('unsupported'))
  ) {
    return 'ANTHROPIC_MODEL_UNAVAILABLE'
  }
  if (status === 529 || status === 503 || lower.includes('overloaded') || lower.includes('unavailable')) {
    return 'ANTHROPIC_UNAVAILABLE'
  }
  return 'API'
}

async function readAnthropicErrorDetail(response: Response): Promise<{
  detail: string
  type?: string
}> {
  let detail = `Anthropic HTTP ${response.status}`
  let type: string | undefined
  try {
    const json = (await response.json()) as {
      error?: { message?: string; type?: string }
      message?: string
      type?: string
    }
    detail = json.error?.message ?? json.message ?? detail
    type = json.error?.type ?? json.type
  } catch {
    /* ignore */
  }
  return { detail, type }
}

function extractAnthropicText(data: unknown): string {
  const d = data as {
    content?: Array<{ type?: string; text?: string }>
    error?: { message?: string }
  }
  if (d.error?.message) throw new AIError(d.error.message, 'API')
  const blocks = d.content ?? []
  return blocks
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('')
}

async function anthropicGenerateOnce(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  options?: StreamOptions
): Promise<{ text: string; model: string }> {
  const apiKey = settings.anthropicApiKey?.trim()
  if (!apiKey) {
    throw new AIError(
      'Anthropic API key missing. Add your key in Settings → Anthropic Claude.',
      'ANTHROPIC_OFFLINE'
    )
  }

  const model = normalizeAnthropicModelId(resolveAnthropicModel(settings, options?.model))
  const payload = toAnthropicPayload(messages)

  let response: Response
  const controller = new AbortController()
  const timeoutMs = 45_000
  const timeoutId = globalThis.setTimeout(
    () => controller.abort('Anthropic request timeout'),
    timeoutMs
  )
  const requestPayload = {
    model,
    max_tokens: options?.numPredict ?? 4096,
    temperature: resolveAnthropicTemperature(settings, options?.temperature),
    ...(payload.system ? { system: payload.system } : {}),
    messages: payload.messages,
  }
  const sanitized = stripUnsupportedAnthropicParams(requestPayload, model)
  if (!supportsAnthropicTemperature(model)) {
    delete (sanitized.payload as Record<string, unknown>).temperature
  }
  console.info(
    `[anthropic] final_payload model=${model} body=${JSON.stringify(sanitized.payload)}`
  )
  if (sanitized.strippedParams.length) {
    console.info(
      `[anthropic] stripped_params model=${model} params=${sanitized.strippedParams.join(',')}`
    )
  }
  try {
    response = await fetch(ANTHROPIC_API_BASE, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(sanitized.payload),
      signal: options?.signal ?? controller.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AIError('Anthropic request aborted or timed out.', 'NETWORK')
    }
    if (err instanceof AIError) throw err
    throw new AIError('Could not reach Anthropic API. Check your network connection.', 'NETWORK')
  } finally {
    globalThis.clearTimeout(timeoutId)
  }

  if (!response.ok) {
    const err = await readAnthropicErrorDetail(response)
    const detail = err.detail
    const code = classifyAnthropicHttpError(response.status, detail)
    if (code === 'ANTHROPIC_RATE_LIMIT') {
      const retryAfter = resolveCloudRetrySeconds(detail, response.headers.get('Retry-After'))
      throwCloudRateLimitError('anthropic', detail, retryAfter)
    }
    if (
      code === 'ANTHROPIC_MODEL_UNAVAILABLE' &&
      response.status === 404 &&
      err.type === 'not_found_error'
    ) {
      const suggested = suggestClosestAnthropicModel(model)
      if (
        settings.anthropicAutoFallbackModel !== false &&
        settings.providerLockEnabled !== true &&
        suggested !== model
      ) {
        return anthropicGenerateOnce(
          { ...settings, anthropicModel: suggested },
          messages,
          options
        )
      }
      throw new AIError(
        `Invalid Anthropic model ID — choose another model${suggested ? ` (try ${suggested})` : ''}`,
        'ANTHROPIC_MODEL_UNAVAILABLE'
      )
    }
    throw new AIError(detail, code)
  }

  const json = await response.json()
  return { text: extractAnthropicText(json), model }
}

async function anthropicGenerate(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  options?: StreamOptions
): Promise<{ text: string; model: string }> {
  const first = await anthropicGenerateOnce(settings, messages, options)
  if (options?.format !== 'json') return first

  const parsed = extractFirstJsonObject(first.text, { repair: true })
  if (parsed.data) return first

  const correction: ChatCompletionMessage[] = [
    {
      role: 'system',
      content:
        'Return ONLY valid JSON object. No markdown fences, no prose, no extra keys outside requested schema.',
    },
    {
      role: 'user',
      content:
        `Convert this response to strict JSON object only:\n\n${first.text}\n\n` +
        'Respond with exactly one JSON object.',
    },
  ]
  return anthropicGenerateOnce(settings, correction, {
    ...options,
    format: undefined,
  })
}

export const anthropicProvider: AIProvider = {
  id: 'anthropic',
  async streamChatCompletion(settings, messages, onDelta, options) {
    if (!hasAnthropicApiKey(settings)) {
      throw new AIError(
        'Anthropic API key missing. Add your key in Settings.',
        'ANTHROPIC_OFFLINE'
      )
    }
    const { text, model } = await anthropicGenerate(settings, messages, options)
    if (text) onDelta(text)

    const resolution: AIProviderResolution = {
      providerId: 'anthropic',
      cloudBoost: true,
      model,
      reasons: ['anthropic_cloud'],
    }
    return { text, resolution }
  },
}
