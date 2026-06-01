import type { AppSettings } from '@/types'
import { normalizeOllamaUrl } from '@/lib/ollama-url'

export const DEFAULT_EMBED_MODEL = 'nomic-embed-text'

export interface EmbedResult {
  ok: boolean
  embedding: number[]
  model: string
  error?: string
}

export async function embedText(
  settings: AppSettings,
  text: string,
  opts?: { model?: string }
): Promise<EmbedResult> {
  const model = opts?.model ?? DEFAULT_EMBED_MODEL
  const base = normalizeOllamaUrl(settings.ollamaBaseUrl)
  const prompt = text.trim().slice(0, 8000)
  if (!prompt) {
    return { ok: false, embedding: [], model, error: 'Empty text' }
  }

  try {
    const res = await fetch(`${base}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return {
        ok: false,
        embedding: [],
        model,
        error: `Embeddings HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}`,
      }
    }
    const data = (await res.json()) as { embedding?: number[] }
    if (!Array.isArray(data.embedding) || !data.embedding.length) {
      return { ok: false, embedding: [], model, error: 'No embedding vector in response' }
    }
    return { ok: true, embedding: data.embedding, model }
  } catch (e) {
    return {
      ok: false,
      embedding: [],
      model,
      error: e instanceof Error ? e.message : 'Embedding request failed',
    }
  }
}

export async function isEmbeddingModelAvailable(settings: AppSettings): Promise<boolean> {
  const base = normalizeOllamaUrl(settings.ollamaBaseUrl)
  try {
    const res = await fetch(`${base}/api/tags`, { method: 'GET' })
    if (!res.ok) return false
    const data = (await res.json()) as { models?: { name: string }[] }
    const names = (data.models ?? []).map((m) => m.name.toLowerCase())
    return names.some(
      (n) =>
        n.includes('embed') ||
        n.startsWith(DEFAULT_EMBED_MODEL) ||
        n.includes('nomic-embed')
    )
  } catch {
    return false
  }
}
