import { describe, expect, it } from 'vitest'
import {
  isGreenfieldOutcomeSatisfied,
  isSoftVerificationCheckId,
} from '@/lib/agent/greenfield-outcome-gate'
import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'

describe('isSoftVerificationCheckId', () => {
  it('classifies blueprint and stale checks as soft', () => {
    expect(isSoftVerificationCheckId('preview_layout')).toBe(true)
    expect(isSoftVerificationCheckId('blueprint_has_form')).toBe(true)
    expect(isSoftVerificationCheckId('no_stale_calc-grid')).toBe(true)
    expect(isSoftVerificationCheckId('generic_no_todo_markers')).toBe(false)
  })
})

describe('isGreenfieldOutcomeSatisfied', () => {
  const technical = {
    buildPassed: true,
    previewRunning: true,
    diagnosticsClear: true,
    patchesApplied: true,
  }

  it('passes when only soft checks fail', () => {
    const taskVerification: TaskVerificationResult = {
      taskStatus: 'partially_met',
      checks: [
        {
          id: 'blueprint_keyword',
          label: 'keyword',
          required: true,
          passed: false,
        },
      ],
      missingRequired: ['keyword'],
    }
    expect(
      isGreenfieldOutcomeSatisfied({
        runStartedAsGreenfield: true,
        technical,
        taskVerification,
        changedFilesCount: 3,
      })
    ).toBe(true)
  })
})
