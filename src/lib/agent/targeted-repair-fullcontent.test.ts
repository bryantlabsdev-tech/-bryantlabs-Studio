import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'
import {
  editFileValidationRetryMessage,
  validateEditFileForm,
} from '@/lib/agent/tool-loop/edit-file-args'
import { buildTargetedTsRepairRetryPrompt } from '@/lib/agent/targeted-surgical-edit'
import { buildEditValidationRecoveryMessage } from '@/lib/agent/edit-recovery'
import { buildTargetedRepairObjective } from '@/lib/agent/targeted-error-repair'
import type { StructuredDiagnostic } from '@/types/agent-run'

const APP_PATH = 'src/App.tsx'

const TS2454_OBJECTIVE = buildTargetedRepairObjective('Calculator UI', [
  {
    id: '1',
    file: APP_PATH,
    line: 46,
    severity: 'error',
    message: "Variable 'result' is used before being assigned.",
    tsCode: 'TS2454',
    source: 'build',
    raw: '',
  } satisfies StructuredDiagnostic,
])

describe('targeted repair fullContent loop guard', () => {
  const policy = resolveFileEditPolicy({
    path: APP_PATH,
    runCreatedFiles: new Set([APP_PATH]),
    isTargetedRepair: true,
    tsDiagnosticCode: 'TS2454',
    objective: TS2454_OBJECTIVE,
    beforeContent: buildCalculatorAppTsx(),
  })

  it('rejects fullContent with allowFullRewrite during targeted surgical repair', () => {
    const form = validateEditFileForm(
      {
        path: APP_PATH,
        fullContent: buildCalculatorAppTsx(),
        allowFullRewrite: true,
        summary: 'rewrite',
      },
      {
        path: APP_PATH,
        fileEditPolicy: policy,
        isTargetedRepair: true,
        objective: TS2454_OBJECTIVE,
      }
    )
    expect(form.ok).toBe(false)
    if (!form.ok) {
      expect(form.message).toBe(
        buildTargetedTsRepairRetryPrompt({
          line: 46,
          tsCode: 'TS2454',
          variableName: 'result',
        })
      )
      expect(form.message).not.toContain('BROAD UI REBUILD')
      expect(form.message).not.toContain('ENTIRE_VALID_APP_TSX_FILE')
      expect(form.message).not.toMatch(/form\s+A/i)
    }
  })

  it('validation retry uses surgical-only prompt (no broad UI reminder)', () => {
    const retry = editFileValidationRetryMessage(
      'fullContent blocked',
      undefined,
      policy,
      APP_PATH,
      undefined,
      { isTargetedRepair: true, objective: TS2454_OBJECTIVE }
    )
    expect(retry).toContain('Targeted TypeScript repair.')
    expect(retry).not.toContain('Replace App with calculator UI')
    expect(retry).not.toContain('broadUiRebuildPromptUsed')
    expect(retry).not.toContain('ENTIRE_VALID_APP_TSX_FILE')
  })

  it('patch validation recovery does not inject broad UI rebuild instructions', () => {
    const recovery = buildEditValidationRecoveryMessage({
      path: APP_PATH,
      details: [{ code: 'jsx', message: 'unbalanced tag' }],
      retryCount: 1,
      maxRetries: 3,
      escalated: false,
      beforeContent: buildCalculatorAppTsx(),
      objective: TS2454_OBJECTIVE,
      fileEditPolicy: policy,
      isTargetedRepair: true,
    })
    expect(recovery).toContain('TARGETED TYPESCRIPT REPAIR FAILED')
    expect(recovery).toContain('[jsx] unbalanced tag')
    expect(recovery).toContain(
      buildTargetedTsRepairRetryPrompt({
        line: 46,
        tsCode: 'TS2454',
        variableName: 'result',
      })
    )
    expect(recovery).not.toContain('FULL COMPONENT REGENERATION')
    expect(recovery).not.toContain('BROAD UI REBUILD')
  })
})
