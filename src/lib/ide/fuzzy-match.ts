/** Lightweight fuzzy match (subsequence) tuned for file paths and command labels */

export interface FuzzyRange {
  start: number
  end: number
}

export function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase()
  const t = target.toLowerCase()
  if (!q) return 1
  if (q.length > t.length) return -1

  let qi = 0
  let score = 0
  let prev = -2

  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue
    score += 12
    if (prev === i - 1) score += 6
    const prevChar = i > 0 ? t[i - 1] : '/'
    if (prevChar === '/' || prevChar === '\\' || prevChar === '.' || prevChar === '-' || prevChar === '_') {
      score += 10
    }
    if (i === 0) score += 8
    prev = i
    qi++
  }

  if (qi < q.length) return -1
  score -= t.length * 0.02
  if (target.endsWith(q)) score += 4
  return score
}

export function fuzzyMatchRanges(query: string, target: string): FuzzyRange[] {
  const q = query.trim().toLowerCase()
  const t = target
  if (!q) return []

  const ranges: FuzzyRange[] = []
  let qi = 0
  let start = -1

  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i].toLowerCase() !== q[qi]) continue
    if (start < 0) start = i
    qi++
    if (qi >= q.length || t[i + 1]?.toLowerCase() !== q[qi]) {
      ranges.push({ start, end: i + 1 })
      start = -1
    }
  }

  return ranges
}

export function fuzzyRank<T>(
  items: T[],
  query: string,
  getLabel: (item: T) => string,
  limit = 40
): { item: T; score: number; label: string }[] {
  const q = query.trim()
  if (!q) {
    return items.slice(0, limit).map((item) => ({
      item,
      score: 1,
      label: getLabel(item),
    }))
  }

  const ranked: { item: T; score: number; label: string }[] = []
  for (const item of items) {
    const label = getLabel(item)
    const score = fuzzyScore(q, label)
    if (score >= 0) ranked.push({ item, score, label })
  }

  ranked.sort((a, b) => b.score - a.score)
  return ranked.slice(0, limit)
}
