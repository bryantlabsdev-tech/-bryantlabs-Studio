import { describe, expect, it } from 'vitest'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'
import { validateEditFileForm } from '@/lib/agent/tool-loop/edit-file-args'
import { requiresBroadUiFullContentForm } from '@/lib/agent/broad-ui-edit-prompt'
import { buildTargetedRepairObjective } from '@/lib/agent/targeted-error-repair'
import type { StructuredDiagnostic } from '@/types/agent-run'

const APP_PATH = 'src/App.tsx'
const CALC_OBJECTIVE = 'Build a calculator app with keypad'

describe('targeted repair after broad UI direct generation', () => {
  const generatedApp = buildCalculatorAppTsx()

  it('broad UI generation policy allows fullContent on run-created App', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      runCreatedFiles: new Set([APP_PATH]),
      objective: CALC_OBJECTIVE,
      beforeContent: generatedApp,
      isTargetedRepair: false,
    })
    expect(r.selectedPolicy).toBe('fullContentOnly')
    expect(requiresBroadUiFullContentForm(r)).toBe(false)
  })

  it('TS2872 targeted repair overrides broad UI and run-created fullContentOnly', () => {
    const r = resolveFileEditPolicy({
      path: APP_PATH,
      runCreatedFiles: new Set([APP_PATH]),
      runCreatedFilePaths: [APP_PATH],
      isTargetedRepair: true,
      tsDiagnosticCode: 'TS2872',
      objective: buildTargetedRepairObjective(CALC_OBJECTIVE, [
        {
          id: '1',
          file: APP_PATH,
          line: 68,
          severity: 'error',
          message: 'TS2872: This kind of expression is always truthy.',
          source: 'build',
          raw: 'TS2872',
          tsCode: 'TS2872',
        } satisfies StructuredDiagnostic,
      ]),
      beforeContent: generatedApp,
    })
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBe(false)
    expect(r.requireFullContentOnly).toBe(false)
    expect(r.reason).toMatch(/TypeScript diagnostic targeted fix \(TS2872/)
  })

  it('targeted repair accepts find+replace on generated App.tsx', () => {
    const policy = resolveFileEditPolicy({
      path: APP_PATH,
      runCreatedFiles: new Set([APP_PATH]),
      isTargetedRepair: true,
      tsDiagnosticCode: 'TS2872',
      objective: 'Fix TS2872 on line 68',
      beforeContent: generatedApp,
    })
    const form = validateEditFileForm(
      {
        path: APP_PATH,
        find: 'window.addEventListener',
        replace: 'window.addEventListener',
        summary: 'noop test patch anchor',
      },
      { path: APP_PATH, fileEditPolicy: policy, beforeContent: generatedApp }
    )
    expect(form.ok).toBe(true)
    expect(form.form).toBe('find_replace')
    expect(requiresBroadUiFullContentForm(policy)).toBe(false)
  })
})
