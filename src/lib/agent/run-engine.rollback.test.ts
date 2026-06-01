import { describe, expect, it } from 'vitest'
import { reconcileRunArtifactsAfterRollback } from '@/lib/agent/run-engine'

describe('reconcileRunArtifactsAfterRollback', () => {
  it('removes restored paths from changed files and patches', () => {
    const changedFiles = ['src/App.tsx', 'src/styles.css', 'src/App.tsx']
    const patches = [
      { id: '1', path: 'src/App.tsx' },
      { id: '2', path: 'src/styles.css' },
      { id: '3', path: 'src/main.tsx' },
    ] as Array<{ id: string; path: string }>

    const result = reconcileRunArtifactsAfterRollback(
      changedFiles,
      patches as never,
      ['src/App.tsx', 'src/styles.css']
    )

    expect(result.changedFiles).toEqual([])
    expect(result.patches.map((p) => p.path)).toEqual(['src/main.tsx'])
    expect(result.rolledBackPatchCount).toBe(2)
  })

  it('returns deduped changed files when no restore paths are provided', () => {
    const result = reconcileRunArtifactsAfterRollback(
      ['src/App.tsx', 'src/App.tsx', 'src/main.tsx'],
      [{ id: '1', path: 'src/App.tsx' }, { id: '2', path: 'src/main.tsx' }] as never,
      []
    )

    expect(result.changedFiles).toEqual(['src/App.tsx', 'src/main.tsx'])
    expect(result.rolledBackPatchCount).toBe(0)
  })
})
