import { describe, expect, it } from 'vitest'
import { verifyPreviewDom } from '@/lib/agent/task-verification/preview-dom'
import type { TaskRequirement, TaskVerificationContext } from '@/lib/agent/task-verification/types'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

const DOM_REQS: TaskRequirement[] = [
  { id: 'preview_no_placeholder_ui', label: 'No placeholder UI', type: 'dom', required: true },
  { id: 'preview_prompt_keywords', label: 'Prompt terms in UI', type: 'dom', required: true },
  { id: 'preview_generic_min_content', label: 'Visible content', type: 'dom', required: true },
  { id: 'preview_layout_changed', label: 'Layout/content visible', type: 'dom', required: true },
]

function ctx(snapshot: PreviewDomSnapshot, objective: string): TaskVerificationContext {
  return {
    objective,
    projectId: 'p1',
    changedFiles: ['src/App.tsx'],
    fileContents: {},
    technical: {
      patchesApplied: true,
      buildPassed: true,
      previewRunning: true,
      diagnosticsClear: true,
    },
    requirements: DOM_REQS,
    previewDom: snapshot,
  }
}

function check(id: string, checks: ReturnType<typeof verifyPreviewDom>['checks']) {
  return checks.find((c) => c.id === id)!
}

describe('preview-dom relaxed heuristics (P3)', () => {
  it('passes a working Notes app even though it contains the word "todo" and input placeholders', () => {
    const snapshot: PreviewDomSnapshot = {
      ok: true,
      visibleText: ['My Notes', 'Todo: buy milk', 'Done'],
      buttons: [{ text: 'Add note' }, { text: 'Delete' }],
      inputs: [{ placeholder: 'Add a note…' }],
      classCounts: { 'notes-list': 1, 'note-card': 3 },
    }
    const { checks } = verifyPreviewDom(ctx(snapshot, 'Build a notes app'))
    expect(check('preview_no_placeholder_ui', checks).passed).toBe(true)
    expect(check('preview_generic_min_content', checks).passed).toBe(true)
    expect(check('preview_layout_changed', checks).passed).toBe(true)
  })

  it('prompt-keyword check is informational and never fails', () => {
    const snapshot: PreviewDomSnapshot = {
      ok: true,
      visibleText: ['Expense Tracker'],
      buttons: [{ text: 'Add' }],
      inputs: [{ placeholder: 'Amount' }],
      classCounts: { 'app-main': 1 },
    }
    const { checks } = verifyPreviewDom(
      ctx(snapshot, 'Fix the add behavior — new rows should appear as a second entry')
    )
    // "behavior"/"second" are not rendered but the run must not fail on it.
    expect(check('preview_prompt_keywords', checks).passed).toBe(true)
  })

  it('a minimal app with only a single button passes min-content', () => {
    const snapshot: PreviewDomSnapshot = {
      ok: true,
      visibleText: ['Go'],
      buttons: [{ text: 'Go' }],
      inputs: [],
      classCounts: { root: 1 },
    }
    const { checks } = verifyPreviewDom(ctx(snapshot, 'Build a tiny app'))
    expect(check('preview_generic_min_content', checks).passed).toBe(true)
  })

  it('still flags a real BLAI/Vite scaffold placeholder shell', () => {
    const snapshot: PreviewDomSnapshot = {
      ok: true,
      visibleText: ['Vite + React', 'Edit src/App.tsx to get started'],
      buttons: [],
      inputs: [],
      classCounts: { card: 1 },
    }
    const { checks } = verifyPreviewDom(ctx(snapshot, 'Build an expense tracker'))
    expect(check('preview_no_placeholder_ui', checks).passed).toBe(false)
  })
})
