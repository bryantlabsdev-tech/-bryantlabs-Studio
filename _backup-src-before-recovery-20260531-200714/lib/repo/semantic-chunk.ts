import { INDEXABLE_EXTENSIONS, PRIORITY_EXTENSIONS } from '@/lib/repo/constants'

export interface SourceChunk {
  path: string
  chunkIndex: number
  content: string
}

const CHUNK_SIZE = 640
const CHUNK_OVERLAP = 96
const MAX_FILE_CHARS = 48_000

/** Split file content into overlapping chunks for embedding. */
export function chunkFileContent(path: string, raw: string): SourceChunk[] {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  if (!INDEXABLE_EXTENSIONS.has(ext)) return []

  const content = raw.slice(0, MAX_FILE_CHARS).trim()
  if (!content) return []

  if (content.length <= CHUNK_SIZE) {
    return [{ path, chunkIndex: 0, content }]
  }

  const chunks: SourceChunk[] = []
  let start = 0
  let index = 0
  while (start < content.length) {
    let end = Math.min(start + CHUNK_SIZE, content.length)
    if (end < content.length) {
      const slice = content.slice(start, end)
      const breakAt = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(';'))
      if (breakAt > CHUNK_SIZE * 0.4) end = start + breakAt + 1
    }
    const piece = content.slice(start, end).trim()
    if (piece.length > 40) {
      chunks.push({ path, chunkIndex: index++, content: piece })
    }
    if (end >= content.length) break
    start = Math.max(end - CHUNK_OVERLAP, start + 1)
  }
  return chunks
}

export function scorePathForEmbedding(path: string): number {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  let score = PRIORITY_EXTENSIONS.has(ext) ? 10 : 3
  if (path.includes('src/')) score += 4
  if (/\.(test|spec)\./i.test(path)) score += 2
  if (path.endsWith('package.json')) score += 6
  return score
}
