import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('@/lib/repo/service', () => ({
  rescanProjectRepo: vi.fn(),
}))

vi.mock('@/lib/agent/agent-run-preflight', () => ({
  ensureProjectReadyForAgentRun: vi.fn(),
}))

import { rescanProjectRepo } from '@/lib/repo/service'
import { ensureProjectReadyForAgentRun } from '@/lib/agent/agent-run-preflight'
import { refreshWorkspaceStateAfterScaffold } from '@/lib/agent/post-scaffold-pipeline'

describe('refreshWorkspaceStateAfterScaffold', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('skips rescan when scaffold already indexed', async () => {
    const logs: string[] = []
    vi.mocked(ensureProjectReadyForAgentRun).mockResolvedValue({
      catalog: { entries: [], projectId: 'p1' },
      fileMap: {
        projectId: 'p1',
        existingPaths: new Set(['package.json', 'src/App.tsx']),
        indexedPaths: new Set(['package.json', 'src/App.tsx']),
        missingOnDisk: [],
        notInIndex: [],
        discoveredAt: Date.now(),
      },
      planDiscovery: { filesDiscovered: [], plannerReferencesBlocked: [] },
      indexedCount: 2,
      repoPath: '/tmp/app',
      warnings: [],
      rescanned: false,
      greenfieldBootstrapped: false,
    })

    await refreshWorkspaceStateAfterScaffold({
      projectId: 'p1',
      objective: 'Build an app from scratch',
      skipRescan: true,
      onStatus: (m) => logs.push(m),
    })

    expect(rescanProjectRepo).not.toHaveBeenCalled()
    expect(logs[0]).toBe('refreshWorkspaceState=true')
    expect(logs.some((l) => l.includes('indexRescanned=skipped'))).toBe(true)
  })
})
