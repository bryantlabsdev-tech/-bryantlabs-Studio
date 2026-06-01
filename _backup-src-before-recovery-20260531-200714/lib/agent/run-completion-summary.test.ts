import { describe, expect, it } from 'vitest'
import type { StructuredDiagnostic } from '@/types/agent-run'
import { buildRunCompletionSummary } from '@/lib/agent/run-completion-summary'
import { verifyTaskOutcome } from '@/lib/agent/task-verification'
import { extractTaskRequirements } from '@/lib/agent/task-verification/requirements'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

const OLD_CALC = `const [num1, setNum1] = useState('')
<input placeholder="Enter first number" />`

const PREVIEW_OLD: PreviewDomSnapshot = {
  ok: true,
  visibleText: [],
  buttons: [{ text: '+', ariaLabel: 'Add' }],
  inputs: [{ placeholder: 'Enter first number' }, { placeholder: 'Enter second number' }],
  classCounts: {},
}

describe('buildRunCompletionSummary', () => {
  it('uses verification_failed status when task checks fail despite build pass', () => {
    const requirements = extractTaskRequirements(
      'Upgrade calculator to modern keypad',
      'calculator_upgrade'
    )
    const taskVerification = verifyTaskOutcome({
      objective: 'Upgrade calculator to modern keypad',
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: { 'src/App.tsx': OLD_CALC },
      technical: {
        patchesApplied: true,
        buildPassed: true,
        previewRunning: true,
        diagnosticsClear: true,
      },
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: PREVIEW_OLD,
    })

    const completion = buildRunCompletionSummary({
      runStatus: 'verification_failed',
      objective: 'Upgrade calculator',
      changedFiles: ['src/App.tsx'],
      commandsRun: ['npm run build'],
      diagnostics: [] as StructuredDiagnostic[],
      approvalMode: 'auto_safe',
      patchesApproved: 0,
      patchesRejected: 0,
      patchesApplied: 1,
      previewUpdated: true,
      devServerRunning: true,
      taskVerification,
      technicalStatus: taskVerification.technical,
    })

    expect(completion.status).toBe('verification_failed')
    expect(completion.rawText).toContain('Verification failed')
    expect(completion.rawText).not.toMatch(/^Completed\n/m)
    expect(completion.taskVerification?.missingRequired.length).toBeGreaterThan(0)
  })

  it('reports no disk edits when changedFiles is empty', () => {
    const completion = buildRunCompletionSummary({
      runStatus: 'verification_failed',
      objective: 'Add keypad buttons 0-9 to the calculator',
      changedFiles: [],
      commandsRun: [],
      diagnostics: [] as StructuredDiagnostic[],
      approvalMode: 'auto_safe',
      patchesApproved: 0,
      patchesRejected: 0,
      patchesApplied: 0,
      previewUpdated: false,
      devServerRunning: true,
    })

    expect(completion.whatChanged).toContain('No edits reached disk')
    expect(completion.whatChanged).not.toContain('Applied requested edits')
    expect(completion.whatChanged).not.toContain('Updated calculator layout')
  })

  it('uses neutral wording for generic App.tsx/css changes', () => {
    const completion = buildRunCompletionSummary({
      runStatus: 'completed',
      objective: 'Build a dashboard page',
      changedFiles: ['src/App.tsx', 'src/index.css'],
      commandsRun: [],
      diagnostics: [] as StructuredDiagnostic[],
      approvalMode: 'auto_safe',
      patchesApproved: 0,
      patchesRejected: 0,
      patchesApplied: 1,
      previewUpdated: true,
      devServerRunning: true,
    })

    expect(completion.whatChanged).toContain('Updated styles')
    expect(completion.whatChanged).toContain('Updated main app layout and controls')
    expect(completion.whatChanged.join(' ')).not.toMatch(/calculator/i)
  })
})
