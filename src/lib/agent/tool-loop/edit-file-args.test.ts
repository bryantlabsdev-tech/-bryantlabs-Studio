import { describe, expect, it } from 'vitest'
import { validateEditFileForm } from '@/lib/agent/tool-loop/edit-file-args'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'
import {
  buildEditFileTurnReminder,
  editFileValidationRetryMessage,
} from '@/lib/agent/tool-loop/edit-file-args'

const INDEX_CSS = 'src/index.css'
const APP_PATH = 'src/App.tsx'
const VALID_CSS = `body {
  margin: 0;
  font-family: system-ui, sans-serif;
}
`

const SIMPLE_VITE_APP = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div>
      <h1>Vite + React</h1>
      <button onClick={() => setCount((c) => c + 1)}>count is {count}</button>
    </div>
  )
}
`

const CALC_OBJECTIVE =
  'Build a calculator app with keypad, equals, and expression display — create production-quality calculator UI and replace the placeholder app'

describe('validateEditFileForm — CSS', () => {
  it('rejects find without replace before patch build', () => {
    const policy = resolveFileEditPolicy({
      path: INDEX_CSS,
      runCreatedFiles: new Set([INDEX_CSS]),
    })
    const result = validateEditFileForm(
      { path: INDEX_CSS, find: 'body { margin: 0; }', summary: 'update' },
      { path: INDEX_CSS, fileEditPolicy: policy }
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toContain('replace is required when find is provided')
      expect(result.message).not.toContain('full component text')
    }
  })

  it('allows find+replace on run-created index.css', () => {
    const policy = resolveFileEditPolicy({
      path: INDEX_CSS,
      runCreatedFiles: new Set([INDEX_CSS]),
    })
    expect(policy.selectedPolicy).toBe('fullContentAllowed')
    expect(policy.requireFullContentOnly).toBe(false)

    const result = validateEditFileForm(
      {
        path: INDEX_CSS,
        find: 'margin: 0',
        replace: 'margin: 0;\n  padding: 0',
        summary: 'padding',
      },
      { path: INDEX_CSS, fileEditPolicy: policy }
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.form).toBe('find_replace')
  })

  it('allows fullContent on run-created index.css', () => {
    const policy = resolveFileEditPolicy({
      path: INDEX_CSS,
      runCreatedFiles: new Set([INDEX_CSS]),
    })
    const result = validateEditFileForm(
      { path: INDEX_CSS, fullContent: VALID_CSS, summary: 'stylesheet' },
      { path: INDEX_CSS, fileEditPolicy: policy }
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.form).toBe('full_content')
  })
})

describe('edit_file retry prompts', () => {
  it('broad UI validation failure never includes Form A in retry text', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const generic =
      'edit_file on "src/App.tsx" requires form A (find+replace+summary) or form B (fullContent+summary). Example A: …'
    const retry = editFileValidationRetryMessage(generic, undefined, policy, APP_PATH)
    expect(retry).not.toMatch(/form\s+A/i)
    expect(retry).not.toContain('Example A')
    expect(retry).toContain('ENTIRE_VALID_APP_TSX_FILE')
    expect(retry).toContain('broadUiRebuildPromptUsed=true')
  })
  it('broadUiRebuild App.tsx prompt does not contain surgical-only React rule', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    expect(policy.broadUiRebuild).toBe(true)
    expect(policy.selectedPolicy).toBe('fullContentAllowed')

    const reminder = buildEditFileTurnReminder(policy)
    expect(reminder).not.toContain('React: use A only')
    expect(reminder).not.toContain('No fullContent')
    expect(reminder).not.toMatch(/form\s+A/i)
    expect(reminder).not.toContain('Example A')
    expect(reminder).not.toContain('find+replace+summary')
    expect(reminder).toContain('fullContent')
    expect(reminder).toContain('broadUiRebuildPromptUsed=true')
  })

  it('broadUiRebuild index.css prompt requires fullContent', () => {
    const policy = resolveFileEditPolicy({
      path: INDEX_CSS,
      objective: CALC_OBJECTIVE,
      beforeContent: VALID_CSS,
    })
    expect(policy.broadUiRebuild).toBe(true)

    const retry = editFileValidationRetryMessage(
      'Broad UI rebuild requires fullContent',
      undefined,
      policy
    )
    expect(retry).toContain('fullContent')
    expect(retry).toContain('ENTIRE_VALID_CSS_STYLESHEET')
    expect(retry).not.toMatch(/form\s+A/i)
    expect(retry).toContain('broadUiRebuildPromptUsed=true')
  })

  it('targeted repair App.tsx still uses surgical reminder', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: 'Fix TS error on line 12 in App.tsx',
      beforeContent: SIMPLE_VITE_APP,
      isTargetedRepair: true,
    })
    expect(policy.selectedPolicy).toBe('surgicalRequired')

    const reminder = buildEditFileTurnReminder(policy)
    expect(reminder).toContain('React: use A only')
    expect(reminder).not.toContain('Replace App with calculator UI')
  })
})
