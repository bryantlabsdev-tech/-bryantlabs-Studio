import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('@/lib/platform', () => ({
  isElectronDesktop: vi.fn(() => true),
}))

vi.mock('@/lib/electron/api', () => ({
  getElectronAPI: vi.fn(),
}))

import { getElectronAPI } from '@/lib/electron/api'
import { listRepoPathsFromDisk } from '@/lib/repo/list-repo-paths'

describe('listRepoPathsFromDisk', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns paths when IPC succeeds', async () => {
    vi.mocked(getElectronAPI).mockReturnValue({
      listRepoPaths: vi.fn(async () => ({
        ok: true,
        paths: ['src/App.tsx', 'src/index.css'],
        folderName: 'calculator',
      })),
    } as unknown as ReturnType<typeof getElectronAPI>)

    const res = await listRepoPathsFromDisk('p1')
    expect(res.ok).toBe(true)
    expect(res.paths).toContain('src/App.tsx')
    expect(res.paths).toContain('src/index.css')
  })

  it('returns clear error when no folder linked', async () => {
    vi.mocked(getElectronAPI).mockReturnValue({
      listRepoPaths: vi.fn(async () => ({
        ok: false,
        error: 'No repo folder linked. Select a repository folder first.',
      })),
    } as unknown as ReturnType<typeof getElectronAPI>)

    const res = await listRepoPathsFromDisk('p1')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/linked/i)
  })

  it('returns clear error when IPC handler missing', async () => {
    vi.mocked(getElectronAPI).mockReturnValue({
      listRepoPaths: vi.fn(async () => {
        throw new Error("Error invoking remote method 'repo:list-paths': No handler registered")
      }),
    } as unknown as ReturnType<typeof getElectronAPI>)

    const res = await listRepoPathsFromDisk('p1')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/restart/i)
  })
})
