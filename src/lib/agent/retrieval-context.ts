import { searchRepoIndex } from '@/lib/repo/search'
import { searchSemanticIndex } from '@/lib/repo/semantic-index'
import type { RepoSearchHit } from '@/types/repo'
import { db } from '@/db/database'
import { DEFAULT_SETTINGS } from '@/types'

function norm(path: string): string {
  return path.replace(/\\/g, '/')
}

function compactSnippet(snippet: string | undefined, max = 220): string {
  if (!snippet) return ''
  const one = snippet.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`
}

export interface RankedRetrievalHit {
  path: string
  score: number
  snippet: string
  source?: 'keyword' | 'semantic' | 'hybrid'
}

function mergeHits(
  keyword: RankedRetrievalHit[],
  semantic: RankedRetrievalHit[]
): RankedRetrievalHit[] {
  const map = new Map<string, RankedRetrievalHit>()

  for (const h of keyword) {
    map.set(h.path, { ...h, source: 'keyword' })
  }

  for (const h of semantic) {
    const prev = map.get(h.path)
    if (!prev) {
      map.set(h.path, { ...h, source: 'semantic' })
      continue
    }
    const blended = prev.score * 0.45 + h.score * 100 * 0.55
    map.set(h.path, {
      path: h.path,
      score: Math.max(prev.score, blended),
      snippet: prev.snippet || h.snippet,
      source: 'hybrid',
    })
  }

  return [...map.values()].sort((a, b) => b.score - a.score)
}

/** Rank indexed chunks for the current objective (keyword + semantic hybrid). */
export async function rankRetrievalHits(
  projectId: string,
  objective: string,
  opts?: { maxHits?: number; excludePaths?: string[] }
): Promise<RankedRetrievalHit[]> {
  const maxHits = opts?.maxHits ?? 6
  const exclude = new Set((opts?.excludePaths ?? []).map(norm))
  const query = objective.trim()
  if (!query) return []

  const settings = (await db.settings.get('settings')) ?? DEFAULT_SETTINGS

  const hits: RepoSearchHit[] = await searchRepoIndex(projectId, query, maxHits + 4)
  const keywordRanked: RankedRetrievalHit[] = []
  for (const h of hits) {
    const path = norm(h.path)
    if (exclude.has(path)) continue
    keywordRanked.push({
      path,
      score: h.score ?? 0,
      snippet: compactSnippet(h.snippets?.[0]),
      source: 'keyword',
    })
  }

  const semanticRaw = await searchSemanticIndex(projectId, query, maxHits + 4, settings)
  const semanticRanked: RankedRetrievalHit[] = semanticRaw
    .filter((h) => !exclude.has(norm(h.path)))
    .map((h) => ({
      path: norm(h.path),
      score: h.score * 100,
      snippet: compactSnippet(h.snippet),
      source: 'semantic' as const,
    }))

  const merged = mergeHits(keywordRanked, semanticRanked)
  return merged.slice(0, maxHits)
}

/** Prompt block injected each tool-loop turn (retrieval-ranked context). */
export async function buildTurnRetrievalBlock(
  projectId: string,
  objective: string,
  opts?: { maxHits?: number; excludePaths?: string[] }
): Promise<string> {
  const hits = await rankRetrievalHits(projectId, objective, opts)
  if (!hits.length) return ''

  const lines = hits.map((h, i) => {
    const src = h.source ? ` [${h.source}]` : ''
    return `${i + 1}. ${h.path} (score ${h.score.toFixed(1)}${src})${h.snippet ? `\n   ${h.snippet}` : ''}`
  })

  return [
    'RETRIEVAL (ranked repo hits — read_file before editing these paths):',
    ...lines,
  ].join('\n')
}

/** Agent tool: hybrid codebase search. */
export async function runCodebaseSearch(
  projectId: string,
  query: string,
  maxHits = 10
): Promise<{ hits: RankedRetrievalHit[]; note: string }> {
  const hits = await rankRetrievalHits(projectId, query, { maxHits })
  const semanticStatus = hits.some((h) => h.source === 'semantic' || h.source === 'hybrid')
  const note = semanticStatus
    ? 'Hybrid keyword + semantic search'
    : hits.length
      ? 'Keyword search (run repo Scan + ollama pull nomic-embed-text for semantic search)'
      : 'No matches — try list_dir or grep'
  return { hits, note }
}
