import type { AppSettings } from '@/types'
import type { RepoEmbeddingChunk } from '@/types/repo'
import { db } from '@/db/database'
import { DEFAULT_SETTINGS } from '@/types'
import { embedText, isEmbeddingModelAvailable } from '@/lib/ollama/embeddings'
import {
  chunkFileContent,
  scorePathForEmbedding,
  type SourceChunk,
} from '@/lib/repo/semantic-chunk'
import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'

const MAX_CHUNKS_PER_PROJECT = 420
const EMBED_BATCH_PAUSE_MS = 8

export interface SemanticSearchHit {
  path: string
  score: number
  snippet: string
  chunkIndex: number
  source: 'semantic'
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom > 0 ? dot / denom : 0
}

async function loadSettings(): Promise<AppSettings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS
}

/** Build or rebuild semantic embeddings for a project (async, best-effort). */
export async function buildSemanticIndex(
  projectId: string,
  opts?: { settings?: AppSettings; maxChunks?: number }
): Promise<{ ok: boolean; chunkCount: number; message: string }> {
  const settings = opts?.settings ?? (await loadSettings())
  const available = await isEmbeddingModelAvailable(settings)
  if (!available) {
    return {
      ok: false,
      chunkCount: 0,
      message: `Embedding model unavailable. Run: ollama pull nomic-embed-text`,
    }
  }

  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const sourceFiles = files
    .filter((f) => !isGeneratedOrBuildArtifact(f.path))
    .sort((a, b) => scorePathForEmbedding(b.path) - scorePathForEmbedding(a.path))

  const allChunks: SourceChunk[] = []
  for (const file of sourceFiles) {
    if (allChunks.length >= (opts?.maxChunks ?? MAX_CHUNKS_PER_PROJECT)) break
    const pieces = chunkFileContent(file.path, file.content)
    for (const p of pieces) {
      allChunks.push(p)
      if (allChunks.length >= (opts?.maxChunks ?? MAX_CHUNKS_PER_PROJECT)) break
    }
  }

  await db.repoEmbeddings.where('projectId').equals(projectId).delete()

  if (!allChunks.length) {
    return { ok: true, chunkCount: 0, message: 'No indexable chunks' }
  }

  const rows: RepoEmbeddingChunk[] = []
  for (let i = 0; i < allChunks.length; i++) {
    const chunk = allChunks[i]!
    const embedded = await embedText(settings, `${chunk.path}\n${chunk.content}`)
    if (!embedded.ok) {
      return {
        ok: false,
        chunkCount: rows.length,
        message: embedded.error ?? 'Embedding failed',
      }
    }
    rows.push({
      projectId,
      path: chunk.path,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      embedding: embedded.embedding,
      model: embedded.model,
      indexedAt: Date.now(),
    })
    if (i % 4 === 3) {
      await new Promise((r) => setTimeout(r, EMBED_BATCH_PAUSE_MS))
    }
  }

  const BATCH = 100
  for (let i = 0; i < rows.length; i += BATCH) {
    await db.repoEmbeddings.bulkAdd(rows.slice(i, i + BATCH))
  }

  const meta = await db.repoMeta.get(projectId)
  if (meta) {
    await db.repoMeta.put({
      ...meta,
      semanticIndexedAt: Date.now(),
      semanticChunkCount: rows.length,
    })
  }

  return {
    ok: true,
    chunkCount: rows.length,
    message: `Indexed ${rows.length} semantic chunks`,
  }
}

export function scheduleSemanticIndexBuild(projectId: string): void {
  void buildSemanticIndex(projectId).catch((e) => {
    console.warn('[semantic-index]', projectId, e instanceof Error ? e.message : e)
  })
}

/** Update embeddings for specific paths after edits. */
export async function reindexSemanticPaths(
  projectId: string,
  paths: string[]
): Promise<void> {
  const settings = await loadSettings()
  const available = await isEmbeddingModelAvailable(settings)
  if (!available) return

  for (const raw of paths) {
    const path = raw.replace(/\\/g, '/')
    await db.repoEmbeddings
      .where('projectId')
      .equals(projectId)
      .filter((r) => r.path.replace(/\\/g, '/') === path)
      .delete()

    const file = await db.repoFiles
      .where('projectId')
      .equals(projectId)
      .filter((f) => f.path.replace(/\\/g, '/') === path)
      .first()
    if (!file) continue

    const pieces = chunkFileContent(path, file.content)
    for (const chunk of pieces) {
      const embedded = await embedText(settings, `${chunk.path}\n${chunk.content}`)
      if (!embedded.ok) continue
      await db.repoEmbeddings.add({
        projectId,
        path: chunk.path,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        embedding: embedded.embedding,
        model: embedded.model,
        indexedAt: Date.now(),
      })
    }
  }
}

export async function searchSemanticIndex(
  projectId: string,
  query: string,
  maxHits = 8,
  settings?: AppSettings
): Promise<SemanticSearchHit[]> {
  const s = settings ?? (await loadSettings())
  const chunks = await db.repoEmbeddings.where('projectId').equals(projectId).toArray()
  if (!chunks.length) return []

  const embedded = await embedText(s, query)
  if (!embedded.ok) return []

  const scored = chunks
    .map((c) => ({
      path: c.path,
      chunkIndex: c.chunkIndex,
      snippet: c.content.replace(/\s+/g, ' ').trim().slice(0, 220),
      score: cosineSimilarity(embedded.embedding, c.embedding),
      source: 'semantic' as const,
    }))
    .filter((h) => h.score > 0.15)
    .sort((a, b) => b.score - a.score)

  const byPath = new Map<string, (typeof scored)[0]>()
  for (const hit of scored) {
    const prev = byPath.get(hit.path)
    if (!prev || hit.score > prev.score) byPath.set(hit.path, hit)
  }

  return [...byPath.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, maxHits)
}

export async function getSemanticIndexStatus(projectId: string): Promise<{
  ready: boolean
  chunkCount: number
  indexedAt?: number
}> {
  const meta = await db.repoMeta.get(projectId)
  const count = await db.repoEmbeddings.where('projectId').equals(projectId).count()
  return {
    ready: count > 0,
    chunkCount: count,
    indexedAt: meta?.semanticIndexedAt,
  }
}
