import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  applyGreenfieldBundleFile,
  formatBundleApplyLog,
} from '@/lib/agent/bundle-file-apply'
import { buildPatchWithFallbacks } from '@/lib/agent/surgical-patch-build'
import { validateRunCreatedFullContent } from '@/lib/agent/run-created-component-edit'

vi.mock('@/lib/agent/patch', () => ({
  loadFileContentFromIndex: vi.fn(async () => ''),
}))

vi.mock('@/lib/agent/apply', () => ({
  applyPatchesToRepo: vi.fn(async () => ({ batchId: 'b1', changedPaths: ['src/lib/storage.ts'] })),
}))


describe('bundle-file-apply', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('logs bundle apply mode fields', () => {
    const line = formatBundleApplyLog({
      path: 'src/lib/storage.ts',
      runCreatedFile: true,
      hasFullContent: true,
      applySucceeded: true,
    })
    expect(line).toContain('bundleApplyMode=fullContent')
    expect(line).toContain('applyStrategy=full_file_write')
    expect(line).toContain('applySucceeded=true')
  })

  it('applies run-created .ts utility with fullContent', async () => {
    const logs: string[] = []
    const result = await applyGreenfieldBundleFile({
      projectId: 'proj',
      sessionId: 'sess',
      path: 'src/lib/storage.ts',
      fullContent: 'export type Entry = { id: string; amount: number }\n\nexport function loadEntries() { return [] }\n',
      allowDiskApply: true,
      runCreatedFiles: new Set(['src/lib/storage.ts']),
      runCreatedFilePaths: ['src/lib/storage.ts'],
      onLog: (l) => logs.push(l),
    })
    expect(result.ok).toBe(true)
    expect(logs.some((l) => l.includes('runCreatedFile=true'))).toBe(true)
    expect(logs.some((l) => l.includes('applySucceeded=true'))).toBe(true)
  })

  it('applies run-created .tsx component with fullContent', async () => {
    const full = `export default function EntryForm() {
  return <form><input name="amount" /></form>
}
`
    const validated = validateRunCreatedFullContent('src/components/EntryForm.tsx', full)
    expect(validated.ok).toBe(true)

    const result = await applyGreenfieldBundleFile({
      projectId: 'proj',
      sessionId: 'sess',
      path: 'src/components/EntryForm.tsx',
      fullContent: full,
      allowDiskApply: false,
      runCreatedFiles: new Set(['src/components/EntryForm.tsx']),
      runCreatedFilePaths: ['src/components/EntryForm.tsx'],
    })
    expect(result.ok).toBe(true)
    expect(result.patch?.content ?? '').toMatch(/EntryForm|form/i)
  })

  it('utility .ts fullContent uses buildPatchWithFallbacks without React policy', async () => {
    const storageContent =
      'export interface Expense { id: string; amount: number }\nexport const STORAGE_KEY = "expenses"\n'
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/lib/storage.ts',
        fullContent: storageContent,
        allowFullRewrite: true,
      },
      '',
      {
        summary: 'storage module',
        runCreatedFiles: new Set(['src/lib/storage.ts']),
        runCreatedFilePaths: ['src/lib/storage.ts'],
      }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('new_file_full_replace')
    expect(result.patch!.content).toContain('STORAGE_KEY')
    const msg = result.failure ? '' : 'ok'
    expect(msg).not.toMatch(/full component text/i)
  })

  it('EntryForm.tsx fullContent write via buildPatchWithFallbacks', async () => {
    const full = `export default function EntryForm() {
  return (
    <form>
      <label htmlFor="amount">Amount</label>
      <input id="amount" name="amount" type="number" />
    </form>
  )
}
`
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/components/EntryForm.tsx',
        fullContent: full,
        allowFullRewrite: true,
      },
      `export default function EntryForm() {
  return <button>Test Button</button>
}
`,
      {
        summary: 'Entry form',
        runCreatedFiles: new Set(['src/components/EntryForm.tsx']),
        runCreatedFilePaths: ['src/components/EntryForm.tsx'],
      }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('new_file_full_replace')
    expect(result.patch!.content).toContain('htmlFor')
  })
})
