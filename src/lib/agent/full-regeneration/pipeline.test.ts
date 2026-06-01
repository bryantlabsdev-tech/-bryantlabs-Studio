import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@/types'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import { resolveBroadRebuildValidationOpts } from '@/lib/agent/jsx-task-intent'
import { buildGenericReactScaffold } from '@/lib/agent/full-regeneration/generic-scaffold'
import { isMeaningfulContentChange } from '@/lib/agent/full-regeneration/hash'
import { parseFullRegenModelResponse } from '@/lib/agent/full-regeneration/parse-response'
import {
  processFullRegenerationFromRaw,
  runFullRegenerationPipeline,
} from '@/lib/agent/full-regeneration/pipeline'
import { sanitizeAndExtractTsx, stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { autoRepairTsx } from '@/lib/agent/full-regeneration/repair'
import { FULL_REGEN_NO_OP_MESSAGE } from '@/lib/agent/full-regeneration/types'
const PATH = 'src/App.tsx'

const VALID_TSX = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="app counter">
      <p className="count">{count}</p>
      <button type="button" onClick={() => setCount((c) => c + 1)}>Increment</button>
      <button type="button" onClick={() => setCount((c) => c - 1)}>Decrement</button>
      <button type="button" onClick={() => setCount(0)}>Reset</button>
    </div>
  )
}
`

const fakeSettings = { ollamaBaseUrl: 'http://localhost:11434', model: 'test' } as AppSettings

import { parseTsxOfficial } from '@/lib/agent/tsx-official-parse'

describe('universal full regeneration pipeline', () => {
  it('auto-repair does not break valid baseline TSX', () => {
    const repaired = autoRepairTsx(PATH, VALID_TSX)
    expect(parseTsxOfficial(PATH, repaired.content).ok).toBe(true)
  })

  it('1. passes when model returns valid JSON fullContent', async () => {
    const raw = JSON.stringify({
      path: PATH,
      fullContent: VALID_TSX,
      summary: 'counter ui',
    })
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'build a simple counter app',
      before: 'export default function App() { return <div>old</div> }',
      settings: fakeSettings,
      rawModelOutput: raw,
    })
    expect(result.ok).toBe(true)
    expect(result.fullContent).toContain('useState')
    expect(result.validation?.ok).toBe(true)
    expect(result.parseMode).toBe('json')
  })

  it('2. extracts TSX from markdown fence', () => {
    const raw = '```tsx\n' + VALID_TSX + '\n```'
    const { content, validation } = processFullRegenerationFromRaw(PATH, raw)
    expect(validation.ok).toBe(true)
    expect(content).toContain('export default function App')
    expect(stripMarkdownFences(raw)).not.toMatch(/^```/)
  })

  it('3. extracts TSX from prose + code', () => {
    const raw = `Here is the updated component:\n\n${VALID_TSX}\n\nHope this helps!`
    const { content, validation } = processFullRegenerationFromRaw(PATH, raw)
    expect(validation.ok).toBe(true)
    expect(content).not.toMatch(/Hope this helps/i)
    const parsed = parseFullRegenModelResponse(raw, PATH)
    expect(parsed?.parseMode).toBe('plain_tsx')
  })

  it('4. auto-repair fixes common malformed import quotes', () => {
    const broken = VALID_TSX.replace(
      "from 'react'",
      'from react'
    )
    const { content: sanitized } = sanitizeAndExtractTsx(broken)
    const { content, repairs } = autoRepairTsx(PATH, sanitized)
    const { validation } = processFullRegenerationFromRaw(PATH, content)
    expect(repairs.length).toBeGreaterThan(0)
    expect(validation.ok).toBe(true)
  })

  it('5. fails cleanly after invalid TSX and failed repairs without writing broken code', async () => {
    const invalid = `export default function App() {
  return (
    <div>
      <p>{unclosed
    </div>
  )
}
`
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'fix unclosed JSX tag in the component',
      before: VALID_TSX,
      settings: fakeSettings,
      rawModelOutput: invalid,
      repairChat: async () => invalid,
    })
    expect(result.ok).toBe(false)
    expect(result.usedGenericScaffold).toBe(false)
    expect(result.failureMessage).toMatch(/could not generate valid implementation/i)
    expect(result.repairAttempts).toBeGreaterThanOrEqual(1)
    expect(result.fullContent).toBeNull()
  })

  it('6. detects no-op when content matches current file', async () => {
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'fix typo in header label',
      before: VALID_TSX,
      settings: fakeSettings,
      rawModelOutput: JSON.stringify({ path: PATH, fullContent: VALID_TSX, summary: 'same' }),
    })
    expect(result.ok).toBe(false)
    expect(result.noOp).toBe(true)
    expect(result.failureMessage).toBe(FULL_REGEN_NO_OP_MESSAGE)
    expect(isMeaningfulContentChange(VALID_TSX, result.fullContent ?? '')).toBe(false)
  })

  it('7. apply-time validation accepts broad_rebuild large diff', () => {
    const before = 'export default function App() { return <div>starter</div> }'
    const content = buildGenericReactScaffold({
      path: PATH,
      objective: 'build a todo list with add and remove buttons',
    })
    const patch = buildDirectFullRewritePatch({
      path: PATH,
      fullContent: content,
      before,
      summary: 'broad rebuild',
    })
    const opts = resolveBroadRebuildValidationOpts(
      PATH,
      'rebuild the ui for a todo app',
      { beforeContent: before, allowFullRewrite: true }
    )
    const issues = validatePatchDetailed(patch, opts)
    const blocking = issues.filter(
      (i) => i.code === 'jsx_unbalanced' || i.code === 'tsx_parse_error'
    )
    expect(blocking).toHaveLength(0)
    expect(opts.allowLargeDiff).toBe(true)
    expect(opts.allowMultiJsxRootChange).toBe(true)
  })

  it('8. generic scaffold is valid TSX for arbitrary prompts (not app-specific)', async () => {
    const objectives = [
      'build a simple counter app with increment and reset',
      'make a calculator with keypad',
      'create a weather dashboard',
    ]
    for (const objective of objectives) {
      const content = buildGenericReactScaffold({ path: PATH, objective })
      const { validation } = processFullRegenerationFromRaw(PATH, content)
      expect(validation.ok, objective).toBe(true)
      expect(content).not.toMatch(/calculate|keypad|weather\.api/i)
      expect(content).toContain('Placeholder')
    }
  })
})
