import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { validatePatchBatch } from '@/lib/agent/patch-validate'

describe('apply-time patch validation', () => {
  it('rejects large App.tsx rewrite without objective when not marked full_file', () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const base = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: buildCalculatorAppTsx(),
      before,
      summary: 'calculator',
    })
    const patch = {
      ...base,
      kind: 'find_replace' as const,
      producedByStrategy: undefined,
    }
    const strict = validatePatchBatch([patch])
    expect(strict.valid).toHaveLength(0)
    expect(strict.rejected.length).toBeGreaterThan(0)
  })

  it('accepts calculator full rewrite when objective implies broad rebuild', () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: buildCalculatorAppTsx(),
      before,
      summary: 'calculator',
    })
    const batch = validatePatchBatch([patch], {
      objective: 'turn this into a real calculator app with keypad',
    })
    expect(batch.rejected).toHaveLength(0)
    expect(batch.valid).toHaveLength(1)
  })
})
