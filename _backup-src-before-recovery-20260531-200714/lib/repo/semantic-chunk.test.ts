import { describe, expect, it } from 'vitest'
import { chunkFileContent, scorePathForEmbedding } from '@/lib/repo/semantic-chunk'

describe('semantic-chunk', () => {
  it('chunks long files with overlap', () => {
    const body = 'export const x = 1\n'.repeat(80)
    const chunks = chunkFileContent('src/foo.ts', body)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0]!.path).toBe('src/foo.ts')
  })

  it('prioritizes src tsx paths', () => {
    expect(scorePathForEmbedding('src/App.tsx')).toBeGreaterThan(
      scorePathForEmbedding('docs/readme.md')
    )
  })
})
