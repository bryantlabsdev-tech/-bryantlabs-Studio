import type { RepoFileRecord, RepoSearchHit } from '@/types/repo'
import {
  MAX_SEARCH_RESULTS,
  MAX_SNIPPET_CHARS,
  PRIORITY_EXTENSIONS,
} from '@/lib/repo/constants'
import {
  classifySourceTier,
  getSourcePriorityBoost,
  isGeneratedOrBuildArtifact,
  isPrioritySourcePath,
} from '@/lib/repo/source-quality'
import { db } from '@/db/database'

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'could',
  'should',
  'may',
  'might',
  'must',
  'shall',
  'can',
  'need',
  'to',
  'of',
  'in',
  'for',
  'on',
  'with',
  'at',
  'by',
  'from',
  'as',
  'into',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'between',
  'under',
  'again',
  'further',
  'then',
  'once',
  'here',
  'there',
  'when',
  'where',
  'why',
  'how',
  'all',
  'each',
  'few',
  'more',
  'most',
  'other',
  'some',
  'such',
  'no',
  'nor',
  'not',
  'only',
  'own',
  'same',
  'so',
  'than',
  'too',
  'very',
  'just',
  'and',
  'but',
  'if',
  'or',
  'because',
  'until',
  'while',
  'about',
  'against',
  'what',
  'which',
  'who',
  'whom',
  'this',
  'that',
  'these',
  'those',
  'am',
  'it',
  'its',
  'my',
  'me',
  'i',
  'you',
  'your',
  'we',
  'our',
  'they',
  'their',
  'he',
  'she',
  'him',
  'her',
  'please',
  'help',
  'tell',
  'explain',
])

export function tokenizeQuery(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9_./-]+/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
    ),
  ]
}

function extractSnippets(content: string, tokens: string[]): string[] {
  if (!content.trim()) return []
  const lower = content.toLowerCase()
  const snippets: string[] = []
  const used = new Set<number>()

  for (const token of tokens) {
    let idx = lower.indexOf(token)
    while (idx !== -1 && snippets.length < 3) {
      if (![...used].some((s) => Math.abs(s - idx) < 80)) {
        const start = Math.max(0, idx - 120)
        const end = Math.min(content.length, idx + token.length + 200)
        let slice = content.slice(start, end)
        if (start > 0) slice = '…' + slice
        if (end < content.length) slice = slice + '…'
        if (slice.length > MAX_SNIPPET_CHARS) {
          slice = slice.slice(0, MAX_SNIPPET_CHARS) + '…'
        }
        snippets.push(slice)
        used.add(idx)
      }
      idx = lower.indexOf(token, idx + 1)
    }
  }

  if (snippets.length === 0 && content.length > 0) {
    snippets.push(
      content.length > MAX_SNIPPET_CHARS
        ? content.slice(0, MAX_SNIPPET_CHARS) + '…'
        : content
    )
  }

  return snippets
}

function scoreFile(file: RepoFileRecord, tokens: string[]): number {
  if (isGeneratedOrBuildArtifact(file.path)) return -999

  const pathLower = file.path.toLowerCase()
  const nameLower = file.name.toLowerCase()
  const contentLower = file.content.toLowerCase()
  let score = getSourcePriorityBoost(file.path)

  for (const token of tokens) {
    if (pathLower.includes(token)) score += 12
    if (nameLower.includes(token)) score += 10
    if (contentLower.includes(token)) score += 6
  }

  if (PRIORITY_EXTENSIONS.has(file.extension)) score += 2
  if (isPrioritySourcePath(file.path)) score += 8

  return score
}

function toHit(
  file: RepoFileRecord,
  score: number,
  tokens: string[]
): RepoSearchHit {
  return {
    path: file.path,
    name: file.name,
    extension: file.extension,
    score,
    snippets: extractSnippets(file.content, tokens),
    sourceTier: classifySourceTier(file.path),
  }
}

function pickResults(
  scored: { file: RepoFileRecord; score: number }[],
  tokens: string[],
  maxResults: number
): RepoSearchHit[] {
  const sourceHits = scored
    .filter((s) => s.score > 0 && !isGeneratedOrBuildArtifact(s.file.path))
    .slice(0, maxResults)
    .map(({ file, score }) => toHit(file, score, tokens))

  if (sourceHits.length >= maxResults) return sourceHits

  const need = maxResults - sourceHits.length
  if (need <= 0) return sourceHits

  const generatedHits = scored
    .filter(
      (s) =>
        s.score > 0 &&
        isGeneratedOrBuildArtifact(s.file.path) &&
        !sourceHits.some((h) => h.path === s.file.path)
    )
    .slice(0, need)
    .map(({ file, score }) => toHit(file, score, tokens))

  return [...sourceHits, ...generatedHits]
}

export async function searchRepoIndex(
  projectId: string,
  query: string,
  maxResults = MAX_SEARCH_RESULTS
): Promise<RepoSearchHit[]> {
  const tokens = tokenizeQuery(query)
  const allFiles = await db.repoFiles.where('projectId').equals(projectId).toArray()

  const files = allFiles.filter((f) => !isGeneratedOrBuildArtifact(f.path))

  if (files.length === 0 && allFiles.length === 0) return []

  const searchable = files.length > 0 ? files : allFiles

  if (tokens.length === 0) {
    return searchable
      .filter((f) => isPrioritySourcePath(f.path) && PRIORITY_EXTENSIONS.has(f.extension))
      .sort((a, b) => getSourcePriorityBoost(b.path) - getSourcePriorityBoost(a.path))
      .slice(0, maxResults)
      .map((file) => toHit(file, getSourcePriorityBoost(file.path), []))
  }

  const scored = searchable
    .map((file) => ({
      file,
      score: scoreFile(file, tokens),
    }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)

  return pickResults(scored, tokens, maxResults)
}

/** Paths of clean source files used in the last search (for UI / logging) */
export function getSourcePathsFromHits(hits: RepoSearchHit[]): string[] {
  return hits.filter((h) => h.sourceTier === 'source').map((h) => h.path)
}
