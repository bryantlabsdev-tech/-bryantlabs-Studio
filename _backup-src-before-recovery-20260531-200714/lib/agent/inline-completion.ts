import type { AppSettings } from '@/types'
import { completeChat } from '@/lib/ai'
import { checkOllamaConnection, listOllamaModels, normalizeOllamaUrl } from '@/lib/ollama'
import { resolveModelForTier } from '@/lib/performance/tier'
import { INLINE_COMPLETION_LIMITS } from '@/lib/ide/inline-completion-config'
import { buildInlineCompletionContext } from '@/lib/ide/inline-completion-context'
import { stripCodeFences } from '@/lib/ide/selection-range'

export interface InlineCompletionRequest {
  projectId: string | null
  filePath: string
  fileContent: string
  position: { lineNumber: number; column: number }
  prefix: string
  suffix: string
  linePrefix: string
}

export interface InlineCompletionResult {
  insertText: string
  model: string
}

const SYSTEM_PROMPT = `You are a fast inline code completion engine (ghost text).
Output ONLY the text to insert at the cursor — no markdown, no fences, no explanations, no quotes.
Prefer a short single-line continuation unless a multi-line block is clearly required.
Never repeat text already present before the cursor.
Never edit or delete the suffix — only add new characters at the cursor.
Max ${INLINE_COMPLETION_LIMITS.maxCompletionLines} lines and ${INLINE_COMPLETION_LIMITS.maxCompletionChars} characters.`

function sanitizeCompletion(raw: string, linePrefix: string): string | null {
  let t = stripCodeFences(raw)
  t = t.replace(/^['"`]|['"`]$/g, '').trim()
  if (!t) return null

  if (linePrefix && t.startsWith(linePrefix)) {
    t = t.slice(linePrefix.length)
  }

  const doubleNl = t.indexOf('\n\n')
  if (doubleNl >= 0) t = t.slice(0, doubleNl)

  const lines = t.split('\n')
  if (lines.length > INLINE_COMPLETION_LIMITS.maxCompletionLines) {
    t = lines.slice(0, INLINE_COMPLETION_LIMITS.maxCompletionLines).join('\n')
  }

  if (t.length > INLINE_COMPLETION_LIMITS.maxCompletionChars) {
    t = t.slice(0, INLINE_COMPLETION_LIMITS.maxCompletionChars)
  }

  t = t.trimEnd()
  if (!t.trim()) return null
  return t
}

/**
 * Lightweight FIM completion — separate from Composer / selection inline AI.
 */
export async function fetchInlineCompletion(
  settings: AppSettings,
  req: InlineCompletionRequest,
  signal?: AbortSignal
): Promise<InlineCompletionResult | null> {
  const baseUrl = normalizeOllamaUrl(settings.ollamaBaseUrl)
  const online = await checkOllamaConnection(baseUrl, signal)
  if (!online) return null

  let installed: string[] = []
  try {
    installed = await listOllamaModels(baseUrl)
  } catch {
    return null
  }
  if (!installed.length) return null

  const model = resolveModelForTier(settings, 'fast', installed, true)
  const context = await buildInlineCompletionContext(
    req.projectId,
    req.filePath,
    req.fileContent,
    req.position,
    req.prefix,
    req.suffix
  )

  const user = `${context}\n\nContinue at cursor. Output only insertion text:`

  const raw = await completeChat(
    settings,
    [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: user },
    ],
    {
      model,
      temperature: 0.12,
      numCtx: INLINE_COMPLETION_LIMITS.numCtx,
      numPredict: INLINE_COMPLETION_LIMITS.numPredict,
      signal,
    }
  )

  const insertText = sanitizeCompletion(raw, req.linePrefix)
  if (!insertText) return null
  return { insertText, model }
}
