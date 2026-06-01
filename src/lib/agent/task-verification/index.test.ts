import { describe, expect, it } from 'vitest'
import { buildVerificationRetryPrompt } from '@/lib/agent/task-verification'
import type { TaskVerificationResult } from '@/lib/agent/task-verification/types'

function baseResult(profileId: TaskVerificationResult['profileId']): TaskVerificationResult {
  return {
    profileId,
    taskStatus: 'partially_met',
    checks: [
      {
        id: 'missing_ui',
        label: 'Missing required UI',
        required: true,
        passed: false,
      },
    ],
    missingRequired: ['Missing required UI'],
    technical: {
      patchesApplied: true,
      buildPassed: true,
      previewRunning: true,
      diagnosticsClear: true,
    },
  }
}

describe('buildVerificationRetryPrompt', () => {
  it('uses generic retry wording for non-calculator profiles', () => {
    const prompt = buildVerificationRetryPrompt('Build a CRM dashboard', baseResult('generic'))
    expect(prompt).not.toMatch(/two-input calculator|Enter first number/i)
    expect(prompt).toMatch(/minimum changes needed/i)
  })

  it('keeps calculator-specific hint only for calculator profile', () => {
    const prompt = buildVerificationRetryPrompt(
      'Upgrade calculator UI',
      baseResult('calculator_upgrade')
    )
    expect(prompt).toMatch(/calc-shell|generic \.calculator/i)
  })

  it('uses UI fix prompt when build passed and needs_ui_fix', () => {
    const prompt = buildVerificationRetryPrompt('Build calculator app', {
      ...baseResult('calculator_upgrade'),
      taskStatus: 'needs_ui_fix',
    })
    expect(prompt).toContain('Build passed, but UI verification failed')
    expect(prompt).toContain('calc-shell')
    expect(prompt).not.toMatch(/no measurable progress/i)
  })
})
