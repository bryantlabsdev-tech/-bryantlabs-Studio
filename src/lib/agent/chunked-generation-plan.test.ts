import { describe, expect, it } from 'vitest'
import {
  planChunkedGeneration,
  recommendsChunkedGeneration,
  SINGLE_PASS_FILE_CEILING,
  type GenerationFileSpec,
} from '@/lib/agent/chunked-generation-plan'

function specs(paths: string[]): GenerationFileSpec[] {
  return paths.map((path) => ({ path }))
}

describe('recommendsChunkedGeneration', () => {
  it('only chunks beyond the single-pass ceiling', () => {
    expect(recommendsChunkedGeneration(SINGLE_PASS_FILE_CEILING)).toBe(false)
    expect(recommendsChunkedGeneration(SINGLE_PASS_FILE_CEILING + 1)).toBe(true)
  })
})

describe('planChunkedGeneration', () => {
  it('puts foundation first and features after, with dependencies', () => {
    const plan = planChunkedGeneration({
      files: specs([
        'src/main.tsx',
        'src/App.tsx',
        'src/index.css',
        'src/types/models.ts',
        'src/lib/api.ts',
        'src/hooks/useAuth.ts',
        'src/features/contacts/ContactsPage.tsx',
        'src/features/contacts/ContactList.tsx',
        'src/features/deals/DealsPage.tsx',
      ]),
    })

    const foundation = plan.chunks.find((c) => c.id === 'foundation')!
    expect(foundation).toBeDefined()
    expect(foundation.dependsOn).toEqual([])
    expect(foundation.files).toEqual(
      expect.arrayContaining(['src/main.tsx', 'src/App.tsx', 'src/index.css', 'src/types/models.ts'])
    )

    const shared = plan.chunks.find((c) => c.id === 'shared')!
    expect(shared.files).toEqual(
      expect.arrayContaining(['src/lib/api.ts', 'src/hooks/useAuth.ts'])
    )

    const contacts = plan.chunks.find((c) => c.id === 'feature:contacts')!
    expect(contacts.dependsOn).toEqual(expect.arrayContaining(['foundation', 'shared']))
    expect(contacts.files.length).toBe(2)

    // foundation precedes features in emission order
    expect(plan.chunks.findIndex((c) => c.id === 'foundation')).toBeLessThan(
      plan.chunks.findIndex((c) => c.id === 'feature:contacts')
    )
  })

  it('groups route and screen folders distinctly', () => {
    const plan = planChunkedGeneration({
      files: specs([
        'src/App.tsx',
        'src/routes/dashboard/index.tsx',
        'src/screens/Settings/SettingsScreen.tsx',
      ]),
    })
    expect(plan.chunks.some((c) => c.kind === 'route')).toBe(true)
    expect(plan.chunks.some((c) => c.kind === 'screen')).toBe(true)
  })

  it('splits oversized groups into sub-chunks under the per-chunk cap', () => {
    const featureFiles = Array.from({ length: 20 }, (_, i) => `src/features/crm/Widget${i}.tsx`)
    const plan = planChunkedGeneration({
      files: specs(['src/App.tsx', ...featureFiles]),
      maxFilesPerChunk: 8,
    })
    const crmChunks = plan.chunks.filter((c) => c.id.startsWith('feature:crm'))
    expect(crmChunks.length).toBe(3) // 20 / 8 = ceil -> 3
    for (const c of crmChunks) expect(c.files.length).toBeLessThanOrEqual(8)
  })

  it('handles a 50+ file CRM-scale project and flags chunked, not oversized', () => {
    const files: string[] = ['src/main.tsx', 'src/App.tsx', 'src/index.css']
    for (const feat of ['contacts', 'deals', 'tasks', 'reports', 'settings']) {
      for (let i = 0; i < 10; i++) files.push(`src/features/${feat}/${feat}${i}.tsx`)
    }
    const plan = planChunkedGeneration({ files: specs(files) })
    expect(plan.totalFiles).toBeGreaterThanOrEqual(50)
    expect(plan.chunked).toBe(true)
    expect(plan.oversized).toBe(false)
    // every file lands in exactly one chunk
    const placed = plan.chunks.flatMap((c) => c.files)
    expect(new Set(placed).size).toBe(plan.totalFiles)
  })

  it('marks projects beyond the SaaS ceiling as oversized', () => {
    const files = Array.from({ length: 200 }, (_, i) => `src/features/x/F${i}.tsx`)
    const plan = planChunkedGeneration({ files: specs(files) })
    expect(plan.oversized).toBe(true)
  })
})
