import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { parseTsxOfficial } from '@/lib/agent/tsx-official-parse'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { resolveBroadRebuildValidationOpts } from '@/lib/agent/jsx-task-intent'
import { runHeuristicJsxValidation } from '@/lib/agent/patch-validate-heuristics'

describe('TSX official parser', () => {
  it('parses built-in calculator App.tsx without syntax errors', () => {
    const content = buildCalculatorAppTsx()
    const result = parseTsxOfficial('src/App.tsx', content)
    expect(result.ok).toBe(true)
    expect(result.summary).toContain('succeeded')
    expect(result.diagnostics).toHaveLength(0)
  })

  it('heuristic validator may false-positive on calculator but official wins', () => {
    const content = buildCalculatorAppTsx()
    const heuristic = runHeuristicJsxValidation('src/App.tsx', content)
    const official = parseTsxOfficial('src/App.tsx', content)
    expect(official.ok).toBe(true)
    if (heuristic.issues.length > 0) {
      expect(heuristic.stack.unbalanced).toBe(true)
    }
  })
})

describe('patch validation — calculator template', () => {
  it('passes broad full-rewrite validation for known-good template', async () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const content = buildCalculatorAppTsx()
    const patch = buildDirectFullRewritePatch({
      path: 'src/App.tsx',
      fullContent: content,
      before,
      summary: 'calculator template',
    })
    const opts = resolveBroadRebuildValidationOpts(
      'src/App.tsx',
      'turn this into a real calculator app',
      { beforeContent: before, allowFullRewrite: true }
    )
    const issues = validatePatchDetailed(patch, opts)
    const jsxIssues = issues.filter(
      (i) => i.code === 'jsx_unbalanced' || i.code === 'tsx_parse_error'
    )
    expect(jsxIssues).toHaveLength(0)
    expect(issues.filter((i) => i.message.includes('Possible unbalanced'))).toHaveLength(
      0
    )
  })
})
