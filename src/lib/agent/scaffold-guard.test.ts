import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@/types'
import { buildGenericReactScaffold } from '@/lib/agent/full-regeneration/generic-scaffold'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'
import { validatePatchDetailed } from '@/lib/agent/patch-validate'
import { buildDirectFullRewritePatch } from '@/lib/agent/jsx-full-regeneration'
import {
  containsPlaceholderScaffoldContent,
  MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
  userExplicitlyRequestedScaffold,
} from '@/lib/agent/scaffold-guard'

const PATH = 'src/App.tsx'
const WORKING_APP = `import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return (
    <div className="app">
      <p>{count}</p>
      <button type="button" onClick={() => setCount(count + 1)}>Add</button>
    </div>
  )
}
`

const fakeSettings = { ollamaBaseUrl: 'http://localhost:11434', model: 'test' } as AppSettings

describe('scaffold-guard', () => {
  it('detects BLAI placeholder scaffold markers', () => {
    const scaffold = buildGenericReactScaffold({
      path: PATH,
      objective: 'build a counter',
    })
    expect(containsPlaceholderScaffoldContent(scaffold)).toBe(true)
    expect(userExplicitlyRequestedScaffold('create starter scaffold for my app')).toBe(true)
    expect(userExplicitlyRequestedScaffold('build a counter app')).toBe(false)
  })

  it('rejects placeholder scaffold in patch validation by default', () => {
    const scaffold = buildGenericReactScaffold({ path: PATH, objective: 'todo app' })
    const patch = buildDirectFullRewritePatch({
      path: PATH,
      fullContent: scaffold,
      before: WORKING_APP,
      summary: 'test',
    })
    const issues = validatePatchDetailed(patch, {
      beforeContent: WORKING_APP,
      allowFullRewrite: true,
      validationMode: 'regeneration',
    })
    expect(issues.some((i) => i.code === 'placeholder_scaffold')).toBe(true)
  })

  it('allows placeholder scaffold when explicitly requested', () => {
    const scaffold = buildGenericReactScaffold({ path: PATH, objective: 'todo app' })
    const patch = buildDirectFullRewritePatch({
      path: PATH,
      fullContent: scaffold,
      before: WORKING_APP,
      summary: 'test',
    })
    const issues = validatePatchDetailed(patch, {
      beforeContent: WORKING_APP,
      allowFullRewrite: true,
      validationMode: 'regeneration',
      allowPlaceholderScaffold: true,
    })
    expect(issues.some((i) => i.code === 'placeholder_scaffold')).toBe(false)
  })

  it('full regen failure does not write generic scaffold', async () => {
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
      objective: 'build a dashboard',
      before: WORKING_APP,
      settings: fakeSettings,
      rawModelOutput: invalid,
      repairChat: async () => invalid,
    })
    expect(result.ok).toBe(false)
    expect(result.usedGenericScaffold).toBe(false)
    expect(result.fullContent).toBeNull()
    expect(result.failureMessage).toBe(MODEL_IMPLEMENTATION_FAILURE_MESSAGE)
  })

  it('preserves existing app on failure (no scaffold fallback content)', async () => {
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'rebuild the entire UI',
      before: WORKING_APP,
      settings: fakeSettings,
      rawModelOutput: 'not valid tsx at all {{{',
    })
    expect(result.ok).toBe(false)
    expect(result.fullContent).toBeNull()
    expect(result.usedGenericScaffold).toBe(false)
  })

  it('rejects model output that contains placeholder scaffold strings', async () => {
    const scaffoldLike = buildGenericReactScaffold({ path: PATH, objective: 'counter' })
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'build a counter',
      before: 'export default function App() { return <div>old</div> }',
      settings: fakeSettings,
      rawModelOutput: JSON.stringify({
        path: PATH,
        fullContent: scaffoldLike,
        summary: 'counter',
      }),
    })
    expect(result.ok).toBe(false)
    expect(result.failureMessage).toBe(MODEL_IMPLEMENTATION_FAILURE_MESSAGE)
    expect(result.usedGenericScaffold).toBe(false)
  })

  it('explicit scaffold request allows generic fallback on validation failure', async () => {
    const invalid = `export default function App() {
  return <div>{broken</div>
}
`
    const result = await runFullRegenerationPipeline({
      path: PATH,
      objective: 'create starter scaffold for a todo app',
      before: WORKING_APP,
      settings: fakeSettings,
      rawModelOutput: invalid,
      repairChat: async () => invalid,
      allowGenericScaffold: true,
    })
    expect(result.ok).toBe(true)
    expect(result.usedGenericScaffold).toBe(true)
    expect(result.fullContent).toContain('Safe scaffold')
  })
})
