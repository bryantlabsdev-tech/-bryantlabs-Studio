import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  getRunCreatedReactPolicyViolation,
  resolveFileEditPolicy,
} from '@/lib/agent/edit-policy-resolver'
import { validateEditFileForm } from '@/lib/agent/tool-loop/edit-file-args'
import { buildBroadUiCalculatorFallbackPatch } from '@/lib/agent/broad-ui-edit-fallback'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'

const NUMBER_BUTTON = 'src/components/NumberButton.tsx'
const EXISTING_BUTTON = 'src/components/Button.tsx'
const APP_PATH = 'src/App.tsx'
const INDEX_CSS = 'src/index.css'

const VALID_FULL = `export default function NumberButton() {
  return <button type="button">Click</button>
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

const COMPLEX_APP = `import { useReducer, createContext } from 'react'
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom'

const Ctx = createContext(null)

function reducer(state, action) {
  return state
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, { items: [] })
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Link to="/x">Home</Link>} />
      </Routes>
    </BrowserRouter>
  )
}
`

const CALC_OBJECTIVE =
  'Build a calculator app with keypad, equals, and expression display — create production-quality calculator UI and replace the placeholder app'

describe('resolveFileEditPolicy', () => {
  it('run-created NumberButton.tsx → fullContentOnly', () => {
    const r = resolveFileEditPolicy({
      path: NUMBER_BUTTON,
      runCreatedFiles: new Set([NUMBER_BUTTON]),
      runCreatedFilePaths: [NUMBER_BUTTON],
    })
    expect(r.runCreatedFile).toBe(true)
    expect(r.selectedPolicy).toBe('fullContentOnly')
    expect(r.allowFullContentOnReact).toBe(true)
    expect(r.requireFullContentOnly).toBe(true)
    expect(r.disableSurgicalRestrictions).toBe(true)
  })

  it('existing Button.tsx → surgicalRequired', () => {
    const r = resolveFileEditPolicy({
      path: EXISTING_BUTTON,
      runCreatedFiles: new Set([NUMBER_BUTTON]),
    })
    expect(r.runCreatedFile).toBe(false)
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.allowFullContentOnReact).toBe(false)
    expect(r.broadUiRebuild).toBeFalsy()
  })

  it('simple App.tsx + calculator broad rebuild → fullContentAllowed', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    expect(r.selectedPolicy).toBe('fullContentAllowed')
    expect(r.broadUiRebuild).toBe(true)
    expect(r.allowFullRewrite).toBe(true)
    expect(r.allowFullContentOnReact).toBe(true)
    expect(r.disableSurgicalRestrictions).toBe(true)
    expect(r.reason).toMatch(/Broad UI rebuild/)
  })

  it('complex App.tsx + small targeted fix → surgicalRequired', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      objective: 'Fix typo in App title',
      beforeContent: COMPLEX_APP,
      isTargetedRepair: true,
    })
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBe(false)
    expect(r.allowFullRewrite).toBe(false)
  })

  it('complex App.tsx + calculator prompt without targeted repair stays surgical', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: COMPLEX_APP,
    })
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBeFalsy()
  })

  it('index.css + broad calculator task → fullContentAllowed', () => {
    const r = resolveFileEditPolicy({
      path: INDEX_CSS,
      objective: CALC_OBJECTIVE,
      beforeContent: 'body { margin: 0; }',
    })
    expect(r.selectedPolicy).toBe('fullContentAllowed')
    expect(r.broadUiRebuild).toBe(true)
    expect(r.allowFullRewrite).toBe(true)
  })

  it('run-created policy allows fullContent on second edit in same run', () => {
    const runCreated = new Set([NUMBER_BUTTON])
    const second = resolveFileEditPolicy({
      path: NUMBER_BUTTON,
      runCreatedFiles: runCreated,
    })
    expect(second.selectedPolicy).toBe('fullContentOnly')

    const form = validateEditFileForm(
      { path: NUMBER_BUTTON, fullContent: VALID_FULL, summary: 'update' },
      { path: NUMBER_BUTTON, fileEditPolicy: second }
    )
    expect(form.ok).toBe(true)
    if (form.ok) {
      expect(form.form).toBe('full_content')
    }
  })

  it('enhancement intent uses surgicalRequired on run-created App.tsx', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      runCreatedFiles: new Set([APP_PATH]),
      objective:
        'Enhance the existing calculator. Do NOT rebuild from scratch. Keep class names.',
      beforeContent: buildCalculatorAppTsx(),
    })
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBe(false)
    expect(r.requireFullContentOnly).toBe(false)
  })

  it('run-created App.tsx uses surgicalRequired during targeted repair (overrides fullContentOnly)', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      runCreatedFiles: new Set([APP_PATH, NUMBER_BUTTON]),
      runCreatedFilePaths: [APP_PATH],
      isTargetedRepair: true,
      objective: 'Fix TS2872 on src/App.tsx:68 — This kind of expression is always truthy.',
      tsDiagnosticCode: 'TS2872',
      beforeContent: buildCalculatorAppTsx(),
    })
    expect(r.runCreatedFile).toBe(true)
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBe(false)
    expect(r.requireFullContentOnly).toBe(false)
    expect(r.reason).toMatch(/TS2872/)
    expect(getRunCreatedReactPolicyViolation(r, { isTargetedRepair: true })).toBeNull()

    const form = validateEditFileForm(
      {
        path: APP_PATH,
        find: 'display || \'0\'',
        replace: "display ?? '0'",
        summary: 'Fix TS2872',
      },
      { path: APP_PATH, fileEditPolicy: r }
    )
    expect(form.ok).toBe(true)
    if (form.ok) expect(form.form).toBe('find_replace')
  })

  it('flags policy violation when runCreated tsx is not fullContentOnly', () => {
    const bad = {
      path: NUMBER_BUTTON,
      runCreatedFile: true,
      selectedPolicy: 'surgicalRequired' as const,
      reason: 'test',
      requireFullContentOnly: false,
      allowFullContentOnReact: false,
      disableSurgicalRestrictions: false,
    }
    expect(getRunCreatedReactPolicyViolation(bad)).toMatch(/POLICY VIOLATION/)
  })

  it('run-created index.css uses fullContentAllowed, not React fullContentOnly', () => {
    const r = resolveFileEditPolicy({
      path: INDEX_CSS,
      runCreatedFiles: new Set([INDEX_CSS]),
      runCreatedFilePaths: [INDEX_CSS],
    })
    expect(r.runCreatedFile).toBe(true)
    expect(r.selectedPolicy).toBe('fullContentAllowed')
    expect(r.requireFullContentOnly).toBe(false)
    expect(getRunCreatedReactPolicyViolation(r)).toBeNull()
  })

  it('broad App policy allows fullContent in validateEditFileForm', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const form = validateEditFileForm(
      {
        path: APP_PATH,
        fullContent: buildCalculatorAppTsx(),
        summary: 'calculator UI',
      },
      { path: APP_PATH, fileEditPolicy: policy }
    )
    expect(form.ok).toBe(true)
    if (form.ok) {
      expect(form.form).toBe('full_content')
      expect(form.args.allowFullRewrite).toBe(true)
    }
  })

  it('broad App policy rejects surgical find+replace', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      objective: CALC_OBJECTIVE,
      beforeContent: SIMPLE_VITE_APP,
    })
    const form = validateEditFileForm(
      {
        path: APP_PATH,
        find: 'count is',
        replace: 'calc',
        summary: 'x',
      },
      { path: APP_PATH, fileEditPolicy: policy }
    )
    expect(form.ok).toBe(false)
    if (!form.ok) {
      expect(form.message).toMatch(/fullContent/)
    }
  })

  it('existing file blocks fullContent without allowFullRewrite', () => {
    const policy = resolveFileEditPolicy({ path: EXISTING_BUTTON })
    const form = validateEditFileForm(
      { path: EXISTING_BUTTON, fullContent: VALID_FULL, summary: 'x' },
      { path: EXISTING_BUTTON, fileEditPolicy: policy }
    )
    expect(form.ok).toBe(false)
    if (!form.ok) {
      expect(form.message).toMatch(/fullContent blocked/)
    }
  })
})

describe('buildBroadUiCalculatorFallbackPatch', () => {
  it('does not apply template when emergency fallback is off', async () => {
    const result = await buildBroadUiCalculatorFallbackPatch({
      path: APP_PATH,
      before: SIMPLE_VITE_APP,
      objective: CALC_OBJECTIVE,
    })
    expect(result).toBeNull()
  })

  it('does not apply calculator template even when legacy setting is on', async () => {
    const result = await buildBroadUiCalculatorFallbackPatch({
      path: APP_PATH,
      before: SIMPLE_VITE_APP,
      objective: CALC_OBJECTIVE,
      settings: { ...DEFAULT_SETTINGS, useEmergencyTemplateFallback: true },
    })
    expect(result).toBeNull()
  })
})
