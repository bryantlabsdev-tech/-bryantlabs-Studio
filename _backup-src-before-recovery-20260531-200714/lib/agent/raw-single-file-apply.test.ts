import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  applyRawSingleFileToDisk,
  FILE_WRITE_FAILED,
  formatRawSingleFileApplyStartedLog,
  isRawSingleFileApplyFailureReason,
} from '@/lib/agent/raw-single-file-apply'

const writeFile = vi.fn(async () => ({ ok: true }))
const getRepoPath = vi.fn(async () => ({ path: '/tmp/proj' }))

vi.mock('@/lib/agent/patch', () => ({
  loadFileContentFromIndex: vi.fn(async () => ''),
}))

vi.mock('@/lib/agent/repo-intelligence/index-cache', () => ({
  incrementalReindexFiles: vi.fn(async () => undefined),
}))

vi.mock('@/lib/agent/patch-review', () => ({
  refreshWorkspaceAfterPatchApply: vi.fn(async () => undefined),
}))

vi.mock('@/lib/electron/api', () => ({
  getElectronAPI: vi.fn(() => ({ writeFile, getRepoPath })),
}))

vi.mock('@/lib/platform', () => ({
  isElectronDesktop: vi.fn(() => true),
}))

describe('raw-single-file-apply', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('logs apply started', () => {
    expect(formatRawSingleFileApplyStartedLog('src/lib/calculations.ts')).toBe(
      'rawSingleFileApplyStarted path=src/lib/calculations.ts'
    )
  })

  it('classifies file write failures', () => {
    expect(isRawSingleFileApplyFailureReason(FILE_WRITE_FAILED)).toBe(true)
    expect(isRawSingleFileApplyFailureReason('jsx_unclosed_tag')).toBe(false)
  })

  it('writes new .ts file directly without patch build', async () => {
    const logs: string[] = []
    const content = `export function add(a: number, b: number): number {
  return a + b
}
`
    const result = await applyRawSingleFileToDisk({
      projectId: 'proj',
      sessionId: 'sess',
      path: 'src/lib/calculations.ts',
      content,
      allowDiskApply: true,
      onLog: (l) => logs.push(l),
    })
    expect(result.ok).toBe(true)
    expect(writeFile).toHaveBeenCalledWith('proj', 'src/lib/calculations.ts', content)
    expect(logs).toContain('rawSingleFileDirectWriteFallback=true')
    expect(logs.some((l) => l.includes('rawSingleFileApplySucceeded=true'))).toBe(true)
    expect(logs.some((l) => l.includes('bundleApplyMode'))).toBe(false)
    expect(result.patch?.kind).toBe('full_file')
    expect(result.patch?.action).toBe('create')
  })

  it('applies run-created tsx via direct write', async () => {
    const logs: string[] = []
    const full = `export default function EntryForm() {
  return (
    <form>
      <label htmlFor="amount">Amount</label>
      <input id="amount" name="amount" type="number" />
    </form>
  )
}
`
    const result = await applyRawSingleFileToDisk({
      projectId: 'proj',
      sessionId: 'sess',
      path: 'src/components/EntryForm.tsx',
      content: full,
      allowDiskApply: true,
      runCreatedFiles: new Set(['src/components/EntryForm.tsx']),
      runCreatedFilePaths: ['src/components/EntryForm.tsx'],
      onLog: (l) => logs.push(l),
    })
    expect(result.ok).toBe(true)
    expect(logs.some((l) => l.includes('rawSingleFileDirectWriteFallback=true'))).toBe(true)
  })
})
