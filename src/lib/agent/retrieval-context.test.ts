import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('@/lib/repo/search', () => ({
  searchRepoIndex: vi.fn(async () => [
    {
      path: 'src/App.tsx',
      name: 'App.tsx',
      extension: 'tsx',
      score: 5,
      snippets: ['useState counter'],
      sourceTier: 'source' as const,
    },
  ]),
}))

vi.mock('@/lib/repo/semantic-index', () => ({
  searchSemanticIndex: vi.fn(async () => [
    {
      path: 'src/hooks/useCounter.ts',
      score: 0.82,
      snippet: 'export function useCounter',
      chunkIndex: 0,
      source: 'semantic' as const,
    },
  ]),
}))

vi.mock('@/db/database', () => ({
  db: {
    settings: { get: vi.fn(async () => ({ ollamaBaseUrl: 'http://localhost:11434' })) },
  },
}))

import { rankRetrievalHits } from '@/lib/agent/retrieval-context'

describe('retrieval-context hybrid', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('merges keyword and semantic hits', async () => {
    const hits = await rankRetrievalHits('p1', 'counter increment state')
    expect(hits.length).toBeGreaterThanOrEqual(2)
    const paths = hits.map((h) => h.path)
    expect(paths).toContain('src/App.tsx')
    expect(paths).toContain('src/hooks/useCounter.ts')
  })
})
