import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import {
  resolvePatchValidationMode,
  validatePatchDetailed,
  validatePatchBatch,
} from '@/lib/agent/patch-validate'

describe('patch validation modes', () => {
  it('1. small surgical edit uses surgical_validation (sibling roots)', () => {
    const before = `export default function App() {
  return (
    <div>
      <p>1</p>
      <p>2</p>
      <p>3</p>
    </div>
  )
}
`
    const after = before.replace('<p>1</p>', '<p>one</p>').replace('<p>2</p>', '<p>two</p>').replace('<p>3</p>', '<p>three</p>')
    const patch = {
      id: '1',
      path: 'src/App.tsx',
      action: 'update' as const,
      summary: 'tweak',
      reason: 'tweak',
      kind: 'find_replace' as const,
      content: after,
      uncertain: false,
      beforeContent: before,
    }
    const mode = resolvePatchValidationMode(patch, { beforeContent: before })
    expect(mode.mode).toBe('surgical')
    const issues = validatePatchDetailed(patch, { beforeContent: before })
    const sibling = issues.find((i) => i.message.includes('JSX sibling roots'))
    expect(sibling).toBeDefined()
  })

  it('2. full App.tsx rewrite uses regeneration_validation only', () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: buildCalculatorAppTsx(),
      before,
      summary: 'full regen',
    })
    const mode = resolvePatchValidationMode(patch, {
      validationMode: 'regeneration',
      editStrategy: 'full_regeneration',
    })
    expect(mode.mode).toBe('regeneration')
    expect(mode.skippedChecks).toContain('jsx_sibling_roots')

    const issues = validatePatchDetailed(patch, {
      validationMode: 'regeneration',
      editStrategy: 'full_regeneration',
      beforeContent: before,
    })
    expect(issues.find((i) => i.code === 'diff_too_large')).toBeUndefined()
    expect(issues.find((i) => i.message.includes('JSX sibling roots'))).toBeUndefined()
  })

  it('3. broad rebuild after escalation passes apply without sibling rejection', () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: buildCalculatorAppTsx(),
      before,
      summary: 'broad',
    })
    const batch = validatePatchBatch([patch], {
      objective: 'add a reset button to the counter',
      editStrategy: 'full_regeneration',
    })
    expect(batch.rejected).toHaveLength(0)
    expect(batch.valid).toHaveLength(1)
  })

  it('4. large valid TSX rewrite passes when official parser passes', () => {
    const before = 'export default function App() { return <div>x</div> }'
    const content = buildCalculatorAppTsx()
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: content,
      before,
      summary: 'large',
    })
    const issues = validatePatchDetailed(patch, {
      validationMode: 'regeneration',
      allowFullRewrite: true,
      beforeContent: before,
    })
    expect(issues.filter((i) => i.code === 'diff_too_large')).toHaveLength(0)
    expect(issues.filter((i) => i.message.includes('JSX sibling roots'))).toHaveLength(0)
  })

  it('5. malformed full rewrite fails via parser not sibling checks', () => {
    const before = 'export default function App() { return <div /> }'
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: `export default function App() {
  return (
    <div>
      <p>{broken
    </div>
  )
}
`,
      before,
      summary: 'bad',
    })
    const issues = validatePatchDetailed(patch, {
      validationMode: 'regeneration',
      editStrategy: 'full_regeneration',
      beforeContent: before,
    })
    expect(issues.some((i) => i.code === 'tsx_parse_error')).toBe(true)
    expect(issues.some((i) => i.message.includes('JSX sibling roots'))).toBe(false)
  })
})
