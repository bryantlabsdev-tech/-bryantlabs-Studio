import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  hashFileContent,
  ToolLoopProgressionTracker,
} from '@/lib/agent/tool-loop/tool-loop-progression'
import { applyProgressionRoute } from '@/lib/agent/tool-loop/tool-loop-router'
import { resolveProgressionFallbackEdits } from '@/lib/agent/tool-loop/progression-edit-fallback'

const APP_PATH = 'src/App.tsx'
const CALC_OBJECTIVE =
  'Build a calculator app with keypad, equals, and expression display — upgrade the UI from scratch'

describe('applyProgressionRoute', () => {
  const path = 'src/components/NumberButton.tsx'
  const content = `export default function NumberButton() {
  return <button>Test Button</button>
}
`

  it('coerces duplicate read_file to edit_file after file was read', () => {
    const progression = new ToolLoopProgressionTracker()
    progression.recordAfterTool('read_file', { path }, {
      ok: true,
      contentHash: hashFileContent(content),
      readContent: content,
    })

    const route = applyProgressionRoute('read_file', { path }, progression)

    expect(route.action).toBe('coerce')
    expect(route.tool).toBe('edit_file')
    expect(route.args?.path).toBe(path)
    expect(route.path).toBe(path)
    expect(route.message).toMatch(/must call edit_file/i)
    expect(progression.getBlockedReadCount(path)).toBe(1)
  })

  it('forces edit_file turn on second blocked read (no internal fail-fast)', () => {
    const progression = new ToolLoopProgressionTracker()
    progression.recordAfterTool('read_file', { path: APP_PATH }, {
      ok: true,
      contentHash: hashFileContent('export default function App() { return <div /> }'),
      readContent: 'export default function App() { return <div /> }',
    })

    const first = applyProgressionRoute('read_file', { path: APP_PATH }, progression)
    expect(first.action).toBe('coerce')

    const second = applyProgressionRoute('read_file', { path: APP_PATH }, progression)
    expect(second.action).toBe('force_edit_turn')
    expect(second.path).toBe(APP_PATH)
    expect(second.forcedEditPrompt).toMatch(/FORCED EDIT TURN/)
    expect(second.message).not.toMatch(/INTERNAL/)
  })

  it('allows read_file again after edit_file', () => {
    const progression = new ToolLoopProgressionTracker()
    progression.recordAfterTool('read_file', { path }, {
      ok: true,
      contentHash: hashFileContent(content),
    })
    progression.recordAfterTool('edit_file', { path }, { ok: true })

    const route = applyProgressionRoute('read_file', { path }, progression)
    expect(route.action).toBe('allow')
  })
})

describe('resolveProgressionFallbackEdits', () => {
  it('returns null when emergency template fallback is off', async () => {
    const progression = new ToolLoopProgressionTracker()
    progression.recordPreloadedRead(APP_PATH, 'placeholder UI')
    const edits = await resolveProgressionFallbackEdits({
      objective: CALC_OBJECTIVE,
      projectId: 'p1',
      path: APP_PATH,
      progression,
    })
    expect(edits).toBeNull()
  })

  it('returns calculator App.tsx and index.css for broad calculator rebuild', async () => {
    const progression = new ToolLoopProgressionTracker()
    progression.recordPreloadedRead(APP_PATH, 'placeholder UI')

    const edits = await resolveProgressionFallbackEdits({
      objective: CALC_OBJECTIVE,
      projectId: 'p1',
      path: APP_PATH,
      progression,
      settings: { ...DEFAULT_SETTINGS, useEmergencyTemplateFallback: true },
    })

    expect(edits).not.toBeNull()
    expect(edits!.map((e) => e.args.path)).toEqual(['src/App.tsx', 'src/index.css'])
    expect(edits![0].args.allowFullRewrite).toBe(true)
    expect(String(edits![0].args.fullContent)).toContain('calc-grid')
  })
})
