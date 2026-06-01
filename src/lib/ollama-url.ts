import { LOCAL_OLLAMA_URL } from '@/config/local-first'

/** Recursion guard — same raw input during nested calls returns default immediately. */
const normalizingStack = new Set<string>()

/**
 * Pure URL sanitizer. Does not read settings or env.
 * Never calls resolveLocalOllamaUrl.
 */
export function normalizeOllamaUrl(url: string): string {
  const raw = (url ?? '').trim() || LOCAL_OLLAMA_URL

  if (normalizingStack.has(raw)) {
    return LOCAL_OLLAMA_URL
  }

  normalizingStack.add(raw)
  try {
    let s = raw.replace(/\/+$/, '')
    if (!s) return LOCAL_OLLAMA_URL
    if (!/^https?:\/\//i.test(s)) {
      s = `http://${s}`
    }
    return s
  } finally {
    normalizingStack.delete(raw)
  }
}

/**
 * Pick candidate (arg or default), normalize once, log for debug.
 * Only this function should combine config + normalize.
 */
export function resolveLocalOllamaUrl(candidate?: string): string {
  const chosen = candidate?.trim() || LOCAL_OLLAMA_URL
  const final = normalizeOllamaUrl(chosen)
  console.log('[ollama] resolved url', final)
  return final
}

export { LOCAL_OLLAMA_URL as OLLAMA_DEFAULT_URL }
