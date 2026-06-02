import { describe, expect, it } from 'vitest'
import {
  mergeDiagnosticsForRepair,
  resolveConstraintsWithProjectState,
  resolveDomainRunContextWithState,
  roleScoreBoost,
} from '@/lib/agent/run-project-state-ops'
import type { StructuredDiagnostic } from '@/types/agent-run'

describe('mergeDiagnosticsForRepair', () => {
  it('merges prior and current errors', () => {
    const prior: StructuredDiagnostic[] = [
      {
        id: '1',
        severity: 'error',
        message: 'old',
        source: 'build',
        raw: '',
        file: 'src/A.tsx',
      },
    ]
    const current: StructuredDiagnostic[] = [
      {
        id: '2',
        severity: 'error',
        message: 'new',
        source: 'build',
        raw: '',
        file: 'src/B.tsx',
      },
    ]
    const merged = mergeDiagnosticsForRepair(current, prior)
    expect(merged).toHaveLength(2)
  })
})

describe('resolveDomainRunContextWithState', () => {
  it('disables broad rebuild when prior work exists and ask is follow-up', () => {
    const objective =
      'Build a calculator from scratch.\n\nUser follow-up:\nChange button colors only'
    const ctx = resolveDomainRunContextWithState(objective, {
      productIntent: 'app',
      appIntent: 'generic_react_app',
      changedFiles: ['src/components/Button.tsx'],
      createdFiles: [],
      lastDiagnostics: [],
      updatedAt: Date.now(),
    })
    expect(ctx.broadUiRebuild).toBe(false)
    expect(ctx.runStartedAsGreenfield).toBe(false)
  })
})

describe('resolveConstraintsWithProjectState', () => {
  it('merges forbidden paths from persisted snapshot', () => {
    const policy = resolveConstraintsWithProjectState(
      'Add reminders',
      {
        productIntent: 'app',
        appIntent: 'generic_react_app',
        changedFiles: [],
        createdFiles: [],
        lastDiagnostics: [],
        updatedAt: Date.now(),
        persistedConstraints: {
          allowedPaths: null,
          forbiddenPaths: ['src/contexts/AuthContext.tsx'],
          kinds: ['no_auth'],
          uiOnly: false,
          cssOnly: false,
          summary: 'no_auth',
        },
      },
      { extraPaths: ['src/contexts/AuthContext.tsx', 'src/components/List.tsx'] }
    )
    expect(policy.forbiddenPaths).toContain('src/contexts/AuthContext.tsx')
  })
})

describe('roleScoreBoost', () => {
  it('heavily penalizes App entry', () => {
    expect(roleScoreBoost('src/App.tsx', 'entry', 'change button color')).toBeGreaterThan(100)
    expect(
      roleScoreBoost('src/components/Button.tsx', 'component', 'change button color')
    ).toBeLessThan(0)
  })
})
