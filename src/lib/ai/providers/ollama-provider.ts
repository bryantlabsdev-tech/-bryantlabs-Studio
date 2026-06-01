import {
  checkOllamaConnection,
  listOllamaModels,
  OLLAMA_OFFLINE_MESSAGE,
  resolveModelForMode,
  resolveTemperatureForMode,
} from '@/lib/ollama'
import { normalizeOllamaUrl } from '@/lib/ollama-url'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import type { AIProvider } from '@/lib/ai/providers/types'
import type { AICompleteResult, AIProviderResolution } from '@/lib/ai/types'
import { AIError } from '@/lib/ai/errors'

export const ollamaProvider: AIProvider = {
  id: 'ollama',

  async streamChatCompletion(
    settings,
    messages,
    onDelta,
    options
  ): Promise<AICompleteResult> {
    const baseUrl = normalizeOllamaUrl(settings.ollamaBaseUrl)

    const online = await checkOllamaConnection(baseUrl, options?.signal)
    if (!online) {
      throw new AIError(OLLAMA_OFFLINE_MESSAGE, 'OLLAMA_OFFLINE')
    }

    let installed: string[] = []
    try {
      installed = await listOllamaModels(baseUrl)
    } catch {
      throw new AIError(OLLAMA_OFFLINE_MESSAGE, 'OLLAMA_OFFLINE')
    }

    if (installed.length === 0) {
      throw new AIError(
        'No Ollama models installed. Run: ollama pull qwen2.5-coder:3b',
        'API'
      )
    }

    const model =
      options?.model ??
      (options?.mode
        ? resolveModelForMode(settings, options.mode, installed)
        : settings.model)

    if (!installed.includes(model)) {
      throw new AIError(
        `Model "${model}" is not installed. Run: ollama pull ${model}`,
        'API'
      )
    }

    const resolution: AIProviderResolution = {
      providerId: 'ollama',
      cloudBoost: false,
      model,
      reasons: ['local_ollama'],
    }

    const url = `${baseUrl}/api/chat`
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          ...(options?.format === 'json' ? { format: 'json' } : {}),
          options: {
            temperature: resolveTemperatureForMode(
              settings,
              options?.mode,
              options?.temperature
            ),
            num_ctx: options?.numCtx ?? getActiveTierConfig().numCtx,
            ...(options?.numPredict != null ? { num_predict: options.numPredict } : {}),
          },
        }),
        signal: options?.signal,
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      throw new AIError(OLLAMA_OFFLINE_MESSAGE, 'OLLAMA_OFFLINE')
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`
      try {
        const json = (await response.json()) as { error?: string }
        detail = json.error ?? detail
      } catch {
        /* ignore */
      }
      throw new AIError(detail, 'API')
    }

    const reader = response.body?.getReader()
    if (!reader) throw new AIError('No response body', 'API')

    const decoder = new TextDecoder()
    let full = ''
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string }
          }
          const delta = parsed.message?.content ?? ''
          if (delta) {
            full += delta
            onDelta(full)
          }
        } catch {
          /* skip malformed lines */
        }
      }
    }

    return { text: full, resolution }
  },
}
