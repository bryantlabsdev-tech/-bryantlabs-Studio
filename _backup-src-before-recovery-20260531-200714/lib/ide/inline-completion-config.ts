/** Inline ghost-text completion — fast path, separate from Composer. */

export const INLINE_COMPLETION_STORAGE_KEY = 'bl-inline-complete-enabled'

export const INLINE_COMPLETION_LIMITS = {
  prefixLines: 16,
  suffixLines: 10,
  maxPrefixChars: 1400,
  maxSuffixChars: 700,
  maxContextChars: 900,
  maxCompletionChars: 200,
  maxCompletionLines: 3,
  debounceMs: 420,
  debounceFastMs: 180,
  numCtx: 2048,
  numPredict: 72,
} as const

export function isInlineCompletionEnabled(): boolean {
  try {
    const v = localStorage.getItem(INLINE_COMPLETION_STORAGE_KEY)
    if (v === '0') return false
  } catch {
    /* ignore */
  }
  return true
}

export function setInlineCompletionEnabled(enabled: boolean) {
  try {
    localStorage.setItem(INLINE_COMPLETION_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    /* ignore */
  }
}

/** Prefer immediate suggestion after structural edit points. */
export function getInlineCompletionDebounceMs(lineBeforeCursor: string): number {
  const t = lineBeforeCursor.trimEnd()
  if (!t) return INLINE_COMPLETION_LIMITS.debounceMs
  if (/[\n\r]$/.test(lineBeforeCursor)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/\.(\w*)$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/=>\s*$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/\bfunction\s+\w*\s*\([^)]*\)\s*\{\s*$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/\b(const|let|var)\s+\w+\s*=\s*$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/[<]\w+[^>]*\s+\w+$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  if (/\s[a-zA-Z]+=$/.test(t)) return INLINE_COMPLETION_LIMITS.debounceFastMs
  return INLINE_COMPLETION_LIMITS.debounceMs
}

export function shouldRequestInlineCompletion(lineBeforeCursor: string): boolean {
  const t = lineBeforeCursor.trim()
  if (t.length < 1) return false
  if (/^\s*\/\//.test(t) && !t.endsWith(' ')) return false
  if (/^\s*\/\*/.test(t)) return false
  if (/^\s*#/.test(t)) return false
  return true
}
