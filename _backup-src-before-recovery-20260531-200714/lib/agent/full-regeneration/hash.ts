/** Normalize content before comparing hashes (no-op detection). */
export function normalizeForContentHash(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\s+$/g, '')
}

export function stableContentHash(text: string): string {
  const normalized = normalizeForContentHash(text)
  let h = 5381
  for (let i = 0; i < normalized.length; i++) {
    h = ((h << 5) + h) ^ normalized.charCodeAt(i)
  }
  return (h >>> 0).toString(16)
}

export function isMeaningfulContentChange(before: string, after: string): boolean {
  return stableContentHash(before) !== stableContentHash(after)
}
