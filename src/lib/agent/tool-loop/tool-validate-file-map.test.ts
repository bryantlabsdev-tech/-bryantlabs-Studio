import { describe, expect, it } from 'vitest'
import { validateToolArgs } from '@/lib/agent/tool-loop/tool-validate'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

function fileMap(paths: string[]): ProjectFileMap {
  const existingPaths = new Set(paths)
  return {
    projectId: 'p1',
    existingPaths,
    indexedPaths: existingPaths,
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

describe('tool-validate file map', () => {
  it('blocks read_file on paths not on disk', () => {
    const res = validateToolArgs(
      'read_file',
      { path: 'src/components/Button0.tsx' },
      { allowedEditFiles: [], fileMap: fileMap(['src/App.tsx']) }
    )
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.message).toContain('does not exist on disk')
    }
  })

  it('allows read_file on verified paths', () => {
    const res = validateToolArgs(
      'read_file',
      { path: 'src/App.tsx' },
      { allowedEditFiles: [], fileMap: fileMap(['src/App.tsx']) }
    )
    expect(res.ok).toBe(true)
  })
})
