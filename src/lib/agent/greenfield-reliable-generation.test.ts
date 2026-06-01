import { describe, expect, it } from 'vitest'
import { buildComponentStub } from '@/lib/agent/greenfield-component-stubs'
import { GreenfieldCompileSafeRegistry } from '@/lib/agent/greenfield-compile-safe-registry'
import {
  buildUiEnhancementPromptBlock,
  isUiEnhancementPath,
  listReliablePlatformBaselinePaths,
  listUiEnhancementPaths,
  reliablePlannedPathsFullyApplied,
} from '@/lib/agent/greenfield-reliable-generation'
import { validateRawFileContent } from '@/lib/agent/broad-ui-direct-generation'

const PLANNED = [
  'src/types/index.ts',
  'src/lib/auth.ts',
  'src/lib/csv.ts',
  'src/lib/api.ts',
  'src/components/AuthScreen.tsx',
  'src/components/EntryForm.tsx',
  'src/components/ItemTable.tsx',
  'src/components/SummaryPanel.tsx',
  'src/components/DetailPanel.tsx',
  'src/App.tsx',
  'src/index.css',
]

describe('greenfield-reliable-generation', () => {
  it('lists reliable platform baseline paths including App and libs', () => {
    const baseline = listReliablePlatformBaselinePaths(
      PLANNED,
      'Build expense tracker from scratch'
    )
    expect(baseline).toContain('src/lib/api.ts')
    expect(baseline).toContain('src/components/EntryForm.tsx')
    expect(baseline).toContain('src/App.tsx')
    expect(baseline).toContain('src/index.css')
    expect(baseline.length).toBeGreaterThanOrEqual(10)
  })

  it('reliablePlannedPathsFullyApplied requires every planned path', () => {
    expect(reliablePlannedPathsFullyApplied(PLANNED, PLANNED)).toBe(true)
    expect(reliablePlannedPathsFullyApplied(PLANNED, PLANNED.slice(0, -1))).toBe(
      false
    )
  })

  it('lists only UI enhancement paths', () => {
    const ui = listUiEnhancementPaths(PLANNED)
    expect(ui).toContain('src/components/EntryForm.tsx')
    expect(ui).toContain('src/index.css')
    expect(ui).not.toContain('src/lib/api.ts')
    expect(ui).not.toContain('src/App.tsx')
    expect(isUiEnhancementPath('src/App.tsx')).toBe(false)
  })

  it('component stubs pass TSX validation', () => {
    const stub = buildComponentStub('src/components/EntryForm.tsx', PLANNED)
    expect(stub).toBeTruthy()
    const v = validateRawFileContent(
      'src/components/EntryForm.tsx',
      stub!,
      'Build expense tracker from scratch'
    )
    expect(v.ok, v.errors.join('; ')).toBe(true)
    expect(stub).toContain('onSave')
    expect(stub).toContain('onCancelEdit')
    expect(stub).not.toMatch(/useState<Expense>/)
  })

  it('all component stubs pass TSX validation', () => {
    for (const path of PLANNED.filter((p) => p.includes('/components/'))) {
      const stub = buildComponentStub(path, PLANNED)
      expect(stub, path).toBeTruthy()
      const v = validateRawFileContent(path, stub!, 'Build expense tracker from scratch')
      expect(v.ok, `${path}: ${v.errors.join('; ')}`).toBe(true)
    }
  })

  it('SummaryPanel stub includes monthly summary without TSX angle-bracket generics', () => {
    const stub = buildComponentStub('src/components/SummaryPanel.tsx', PLANNED)!
    expect(stub).toContain('SummaryPanelProps')
    expect(stub).toContain('summary-monthly')
    expect(stub).toContain('MonthTotals')
    expect(stub).not.toMatch(/Record\s*</)
    const v = validateRawFileContent(
      'src/components/SummaryPanel.tsx',
      stub,
      'Build expense tracker from scratch'
    )
    expect(v.ok, v.errors.join('; ')).toBe(true)
  })

  it('compile-safe registry reverts to prior content', () => {
    const reg = new GreenfieldCompileSafeRegistry()
    reg.register('src/components/ItemTable.tsx', 'stub-a')
    expect(reg.revert('src/components/ItemTable.tsx')).toBe('stub-a')
  })

  it('enhancement prompt preserves contract language', () => {
    const block = buildUiEnhancementPromptBlock(
      'src/components/SummaryPanel.tsx',
      'export default function SummaryPanel() { return null }'
    )
    expect(block).toContain('UI ENHANCEMENT ONLY')
    expect(block).toContain('same props interface')
  })
})
