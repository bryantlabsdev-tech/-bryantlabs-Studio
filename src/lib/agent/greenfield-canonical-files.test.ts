import { describe, expect, it } from 'vitest'
import {
  buildCanonicalFileContent,
  isGreenfieldPlatformOwnedPath,
  partitionGreenfieldGenerationPaths,
  supportsExpenseTrackerCanonicalProfile,
} from '@/lib/agent/greenfield-canonical-files'
import { inferGreenfieldApiMode } from '@/lib/agent/greenfield-api-contract'

const EXPENSE_PLANNED = [
  'src/types/index.ts',
  'src/lib/api.ts',
  'src/lib/storage.ts',
  'src/lib/auth.ts',
  'src/lib/csv.ts',
  'src/components/EntryForm.tsx',
  'src/components/ItemTable.tsx',
  'src/App.tsx',
]

describe('greenfield-canonical-files', () => {
  it('detects expense tracker canonical profile', () => {
    expect(
      supportsExpenseTrackerCanonicalProfile(
        'Build a production-ready expense tracker',
        EXPENSE_PLANNED
      )
    ).toBe(true)
  })

  it('partitions platform-owned paths away from LLM bundle', () => {
    const { llmPaths, platformOwnedPaths } = partitionGreenfieldGenerationPaths(
      EXPENSE_PLANNED,
      'expense tracker with localStorage'
    )
    expect(platformOwnedPaths).toContain('src/lib/api.ts')
    expect(platformOwnedPaths).toContain('src/App.tsx')
    expect(llmPaths).toContain('src/components/EntryForm.tsx')
    expect(llmPaths).not.toContain('src/lib/api.ts')
  })

  it('emits sync localStorage api', () => {
    const api = buildCanonicalFileContent('src/lib/api.ts', {
      objective: 'expense tracker',
      plannedPaths: EXPENSE_PLANNED,
    })
    expect(api).toBeTruthy()
    expect(inferGreenfieldApiMode(api!)).toBe('sync_local')
  })

  it('marks App and api as platform-owned', () => {
    expect(isGreenfieldPlatformOwnedPath('src/App.tsx')).toBe(true)
    expect(isGreenfieldPlatformOwnedPath('src/lib/api.ts')).toBe(true)
    expect(isGreenfieldPlatformOwnedPath('src/components/ItemTable.tsx')).toBe(
      false
    )
  })
})
