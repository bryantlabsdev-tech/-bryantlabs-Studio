import { describe, expect, it } from 'vitest'
import { buildCalculatorIndexCss } from '@/lib/agent/fallback-templates/calculator'
import {
  shouldSuppressNoProgressRollback,
  isOutcomeVerificationSatisfied,
} from '@/lib/agent/calculator-ui-contract'
import { enrichPreviewDomLayout } from '@/lib/agent/preview-verification/calculator-dom-metrics'
import { PREVIEW_DOM_INSPECT_SCRIPT } from '@/lib/agent/preview-verification/dom-inspect-script'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import { extractTaskRequirements } from '@/lib/agent/task-verification/requirements'
import {
  verifyTaskOutcome,
  VERIFIER_ERROR_USER_MESSAGE,
  buildVerificationRetryPrompt,
} from '@/lib/agent/task-verification'
import { buildCalculatorDomCheck } from '@/lib/agent/task-verification/preview-dom-calculator'

const OBJECTIVE =
  'Upgrade the calculator into a polished modern real calculator with keyboard support'

function technicalOk() {
  return {
    patchesApplied: true,
    buildPassed: true,
    previewRunning: true,
    diagnosticsClear: true,
  }
}

function makeDigitButton(d: string) {
  return { text: d, ariaLabel: d }
}

function classesOnlySnapshot(): PreviewDomSnapshot {
  const base: PreviewDomSnapshot = {
    ok: true,
    visibleText: ['0'],
    buttons: [
      ...['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map(makeDigitButton),
      { text: '+', ariaLabel: '+' },
      { text: '-', ariaLabel: '-' },
      { text: '×', ariaLabel: '×' },
      { text: '÷', ariaLabel: '÷' },
      { text: 'C', ariaLabel: 'Clear' },
      { text: 'DEL', ariaLabel: 'Delete' },
      { text: '=', ariaLabel: 'Equals' },
      { text: '.', ariaLabel: 'Decimal' },
      { text: '±', ariaLabel: 'Sign' },
    ],
    inputs: [],
    classCounts: {
      'calc-shell': 1,
      'calc-display': 1,
      'calc-grid': 1,
      'calc-btn': 18,
    },
    layout: null,
  }
  return enrichPreviewDomLayout(base)
}

describe('calculator verifier_error vs no progress', () => {
  const requirements = extractTaskRequirements(OBJECTIVE, 'calculator_upgrade')

  it('DOM class detection with missing layout metrics => verifier_error', () => {
    const snapshot = classesOnlySnapshot()
    const grid = buildCalculatorDomCheck('preview_calc_css_grid', snapshot)
    expect(grid.verifierError).toBe(true)
    expect(grid.detail).toContain('verifier_error:')

    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx', 'src/index.css'],
      fileContents: {
        'src/App.tsx': '<div class="calc-shell"><div class="calc-display"/><div class="calc-grid"><button class="calc-btn"/></div></div>',
        'src/index.css': 'body { margin: 0; }',
      },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: snapshot,
    })

    expect(result.taskStatus).toBe('verifier_error')
    expect(result.missingRequired).toHaveLength(0)
  })

  it('static fallback passes when CSS contract is present', () => {
    const snapshot = classesOnlySnapshot()
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx', 'src/index.css'],
      fileContents: {
        'src/App.tsx': '<div class="calc-shell"><div class="calc-display"/><div class="calc-grid"><button class="calc-btn"/></div></div>',
        'src/index.css': buildCalculatorIndexCss(),
      },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: snapshot,
    })

    expect(result.taskStatus).toBe('partial_pass_static_verification')
    expect(result.missingRequired).toHaveLength(0)
    expect(
      isOutcomeVerificationSatisfied({
        taskStatus: result.taskStatus,
        buildPassed: true,
      })
    ).toBe(true)
  })

  it('verifier_error suppresses no-progress rollback eligibility', () => {
    expect(
      shouldSuppressNoProgressRollback({
        taskStatus: 'verifier_error',
        buildPassed: true,
      })
    ).toBe(true)
    expect(
      shouldSuppressNoProgressRollback({
        taskStatus: 'partial_pass_static_verification',
        buildPassed: true,
      })
    ).toBe(true)
    expect(
      shouldSuppressNoProgressRollback({
        taskStatus: 'needs_ui_fix',
        buildPassed: true,
      })
    ).toBe(true)
  })

  it('build passed + DOM changed does not use no-progress messaging for verifier_error', () => {
    const snapshot = classesOnlySnapshot()
    const result = verifyTaskOutcome({
      objective: OBJECTIVE,
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: { 'src/App.tsx': 'export default () => null' },
      technical: technicalOk(),
      requirements,
      profileId: 'calculator_upgrade',
      previewDom: snapshot,
    })

    expect(result.taskStatus).toBe('verifier_error')
    const prompt = buildVerificationRetryPrompt(OBJECTIVE, result)
    expect(prompt).toContain(VERIFIER_ERROR_USER_MESSAGE)
    expect(prompt.toLowerCase()).not.toContain('no measurable progress')
  })

  it('inspect script collects elementMetrics and layout', () => {
    expect(PREVIEW_DOM_INSPECT_SCRIPT).toContain('elementMetrics')
    expect(PREVIEW_DOM_INSPECT_SCRIPT).toContain('layout: layout')
    expect(PREVIEW_DOM_INSPECT_SCRIPT).toContain('.calc-shell')
  })
})
