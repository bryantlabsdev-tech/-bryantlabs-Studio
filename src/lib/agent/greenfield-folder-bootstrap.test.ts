import { describe, expect, it, vi, beforeEach } from 'vitest'
import { runGreenfieldFolderBootstrapIfNeeded } from '@/lib/agent/greenfield-folder-bootstrap'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

const EXPENSE_MVP =
  'Build a simple Expense Tracker MVP with add expense, delete expense, total spent, localStorage, and dark mode.'

vi.mock('@/lib/agent/generic-scaffold-flow', () => ({
  ensureGenericWorkspaceScaffold: vi.fn(async () => ({
    scaffolded: true,
    filesWritten: 12,
    ranNpmInstall: true,
    npmInstallStarted: true,
    npmInstallComplete: true,
    indexRescanned: true,
    template: 'react-vite',
    stack: { kind: 'vite_react_ts', needsViteScaffold: false, fileCount: 8 },
    logLine: 'scaffoldCreated=true',
  })),
}))

vi.mock('@/lib/agent/paths', () => ({
  loadIndexedPathCatalog: vi.fn(async () => ({
    entries: [{ path: 'src/App.tsx' }, { path: 'package.json' }],
    projectId: 'p1',
  })),
}))

vi.mock('@/lib/agent/project-file-map', () => ({
  buildProjectFileMap: vi.fn(async () => ({
    projectId: 'p1',
    existingPaths: new Set(['package.json', 'src/App.tsx', 'src/main.tsx']),
    indexedPaths: new Set(['package.json', 'src/App.tsx']),
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  })),
}))

function emptyMap(): ProjectFileMap {
  return {
    projectId: 'p1',
    existingPaths: new Set(),
    indexedPaths: new Set(),
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

describe('runGreenfieldFolderBootstrapIfNeeded', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('bootstraps empty folder for expense MVP prompt', async () => {
    const logs: string[] = []
    const result = await runGreenfieldFolderBootstrapIfNeeded({
      projectId: 'p1',
      objective: EXPENSE_MVP,
      repoPath: '/tmp/new-app',
      fileMap: emptyMap(),
      onLog: (l) => logs.push(l),
    })
    expect(result.bootstrapped).toBe(true)
    expect(result.indexedCount).toBeGreaterThan(0)
    expect(logs.some((l) => l.startsWith('greenfield=true'))).toBe(true)
    expect(logs).toContain('autoScaffoldStarted=true')
    expect(logs.some((l) => l.includes('continueOriginalPrompt=true'))).toBe(true)
  })

  it('skips bootstrap for edit prompts on a populated workspace', async () => {
    const { ensureGenericWorkspaceScaffold } = await import(
      '@/lib/agent/generic-scaffold-flow'
    )
    const result = await runGreenfieldFolderBootstrapIfNeeded({
      projectId: 'p1',
      objective: 'Fix typo in App.tsx',
      repoPath: '/tmp/app',
      fileMap: emptyMap(),
    })
    expect(result.bootstrapped).toBe(false)
    expect(ensureGenericWorkspaceScaffold).not.toHaveBeenCalled()
  })

  it('scaffolds an empty workspace even when the prompt is not textbook greenfield', async () => {
    const { ensureGenericWorkspaceScaffold } = await import(
      '@/lib/agent/generic-scaffold-flow'
    )
    const logs: string[] = []
    const result = await runGreenfieldFolderBootstrapIfNeeded({
      projectId: 'p1',
      objective: 'make me a notes app',
      repoPath: '/tmp/empty-folder',
      fileMap: emptyMap(),
      scaffoldEmptyWorkspace: true,
      onLog: (l) => logs.push(l),
    })
    expect(result.bootstrapped).toBe(true)
    expect(ensureGenericWorkspaceScaffold).toHaveBeenCalled()
    expect(logs.some((l) => l.includes('scaffoldEmptyWorkspace=true'))).toBe(true)
  })
})
