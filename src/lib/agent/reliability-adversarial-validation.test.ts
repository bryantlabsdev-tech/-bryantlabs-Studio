/**
 * Adversarial validation sprint — simulates scenarios A–E at the pure-function /
 * policy layer (no Electron E2E). Documents pass/fail evidence for the reliability upgrade audit.
 */

import { describe, expect, it } from 'vitest'
import type { AgentRun, StructuredDiagnostic } from '@/types/agent-run'
import {
  filterPatchesByConstraints,
  isPathAllowedByConstraints,
  parseEditConstraints,
} from '@/lib/agent/edit-constraints'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { buildErrorFixBatch } from '@/lib/agent/error-fix-batch'
import { pickBroadUiFocusPath, resolveRepairTargetPaths } from '@/lib/agent/edit-targeting'
import {
  resolveDomainRunContextWithState,
  resolveConstraintsWithProjectState,
} from '@/lib/agent/run-project-state-ops'
import {
  isGreenfieldOutcomeSatisfied,
  isSoftVerificationCheckId,
} from '@/lib/agent/greenfield-outcome-gate'
import {
  isEffectiveGreenfieldCreate,
  refreshDomainRunContext,
  shouldEnforceFullOutcomeChecklist,
  shouldRunGreenfieldMandatoryPipeline,
  shouldUseGreenfieldOutcomeGate,
} from '@/lib/agent/run-routing-context'
import {
  mergeProjectStateForFollowUpResume,
  mergeRunProjectState,
} from '@/lib/agent/run-project-state'
import { buildFollowUpResumeRun } from '@/lib/agent/run-follow-up'
import { createFreshDomainRunContext } from '@/lib/agent/app-intent'
import { mergeAllowedEditScopes } from '@/lib/agent/tool-loop/scope-files'
import { getErrorFixAllowedPathsFromTargets } from '@/lib/agent/error-fix-target'
import type { IndexedPathCatalog } from '@/lib/agent/paths'

const CALC_GREENFIELD =
  'Build a production-ready calculator app from scratch with add, subtract, multiply, divide.'

function diag(partial: Partial<StructuredDiagnostic>): StructuredDiagnostic {
  return {
    id: Math.random().toString(36),
    severity: 'error',
    message: '',
    source: 'build',
    raw: '',
    ...partial,
  }
}

function followUp(base: string, msg: string): string {
  return `${base}\n\nUser follow-up:\n${msg}`
}

function mockCatalog(paths: string[]): IndexedPathCatalog {
  const pathSet = new Set(paths)
  return {
    projectId: 'test',
    entries: paths.map((p) => ({
      pathId: p,
      path: p,
      name: p.split('/').pop() ?? p,
      extension: p.split('.').pop() ?? 'tsx',
    })),
    pathSet,
    byBasename: new Map(),
    byNormalized: new Map(paths.map((p) => [p, p])),
  }
}

// —— Scenario A: Calculator → button colors only ——
describe('Adversarial A — calculator → button colors only', () => {
  const objective = followUp(CALC_GREENFIELD, 'Change only the button colors to blue')

  it('does not treat color follow-up as greenfield create', () => {
    expect(isEffectiveGreenfieldCreate(objective)).toBe(false)
    expect(shouldUseGreenfieldOutcomeGate(objective)).toBe(false)
  })

  it('uses surgical edit policy (no broad App rewrite)', () => {
    const policy = resolveEditPolicy({ objective })
    expect(policy.kind).toBe('surgical')
    expect(policy.allowFullRewriteOnPath('src/App.tsx')).toBe(false)
  })

  it('skips greenfield mandatory pipeline on follow-up', () => {
    expect(
      shouldRunGreenfieldMandatoryPipeline({
        objective,
        isErrorFix: false,
        hadGreenfieldStart: true,
      })
    ).toBe(false)
  })

  it('UI-only constraints allow CSS, block App.tsx', () => {
    const policy = parseEditConstraints('UI only — change button colors', {
      extraPaths: ['src/App.tsx', 'src/index.css', 'src/components/CalcButton.tsx'],
    })
    expect(isPathAllowedByConstraints('src/index.css', policy).ok).toBe(true)
    expect(isPathAllowedByConstraints('src/App.tsx', policy).ok).toBe(false)
  })
})

// —— Scenario B: Planner → do not touch auth → add reminders ——
describe('Adversarial B — planner: no auth, add reminders', () => {
  const objective =
    'Add a reminders panel to the planner. Do not touch auth or login flows.'

  it('forbids auth context paths while allowing feature files', () => {
    const policy = parseEditConstraints(objective, {
      extraPaths: [
        'src/contexts/AuthContext.tsx',
        'src/components/RemindersPanel.tsx',
        'src/hooks/useReminders.ts',
      ],
    })
    expect(policy.kinds).toContain('no_auth')
    expect(isPathAllowedByConstraints('src/contexts/AuthContext.tsx', policy).ok).toBe(
      false
    )
    expect(isPathAllowedByConstraints('src/components/RemindersPanel.tsx', policy).ok).toBe(
      true
    )
  })

  it('blocks auth patches at apply filter', () => {
    const policy = parseEditConstraints(objective, {
      extraPaths: [
        'src/contexts/AuthContext.tsx',
        'src/components/RemindersPanel.tsx',
      ],
    })
    const { patches, blocked } = filterPatchesByConstraints(
      [
        { path: 'src/contexts/AuthContext.tsx', content: '', action: 'update' } as never,
        { path: 'src/components/RemindersPanel.tsx', content: '', action: 'update' } as never,
      ],
      policy
    )
    expect(blocked).toContain('src/contexts/AuthContext.tsx')
    expect(patches).toHaveLength(1)
    expect(patches[0].path).toBe('src/components/RemindersPanel.tsx')
  })
})

// —— Scenario C: Broken imports across multiple files ——
describe('Adversarial C — multi-file broken imports repair batch', () => {
  const fileContents = {
    'src/A.tsx': `import { api } from './shared/api'\nexport const A = 1`,
    'src/B.tsx': `import { api } from './shared/api'\nexport const B = 2`,
    'src/App.tsx': `import { A } from './A'\nexport default function App(){return null}`,
  }

  const diagnostics = [
    diag({
      file: 'src/A.tsx',
      tsCode: 'TS2307',
      message: `Cannot find module './shared/api'.`,
    }),
    diag({
      file: 'src/B.tsx',
      tsCode: 'TS2307',
      message: `Cannot find module './shared/api'.`,
    }),
  ]

  it('buildErrorFixBatch groups both importers', () => {
    const batch = buildErrorFixBatch({ diagnostics, fileContents })
    expect(batch).not.toBeNull()
    expect(batch!.targets.length).toBeGreaterThanOrEqual(2)
    const paths = batch!.targets.map((t) => t.filePath)
    expect(paths).toEqual(expect.arrayContaining(['src/A.tsx', 'src/B.tsx']))
  })

  it('resolveRepairTargetPaths includes error files, deprioritizes App unless implicated', () => {
    const targets = resolveRepairTargetPaths({ diagnostics, fileContents })
    expect(targets).toEqual(expect.arrayContaining(['src/A.tsx', 'src/B.tsx']))
    expect(targets).not.toContain('src/App.tsx')
  })

  it('merges batch paths into tool-loop allowed edit scope', () => {
    const batch = buildErrorFixBatch({ diagnostics, fileContents })!
    const catalog = mockCatalog(Object.keys(fileContents))
    const fromTargets = getErrorFixAllowedPathsFromTargets(batch.targets, catalog)
    const merged = mergeAllowedEditScopes(fromTargets)
    expect(merged.length).toBeGreaterThanOrEqual(2)
    expect(merged).toEqual(expect.arrayContaining(['src/A.tsx', 'src/B.tsx']))
  })
})

// —— Scenario D: CSS-only in existing repo ——
describe('Adversarial D — CSS-only edit in existing repo', () => {
  it('only-edit-css scopes patches to stylesheet', () => {
    const policy = parseEditConstraints('Only change CSS — update theme colors', {
      extraPaths: ['src/index.css', 'src/App.tsx', 'src/main.tsx'],
    })
    expect(policy.cssOnly || policy.uiOnly).toBe(true)
    const { patches, blocked } = filterPatchesByConstraints(
      [
        { path: 'src/index.css', content: 'body{}', action: 'update' } as never,
        { path: 'src/App.tsx', content: 'x', action: 'update' } as never,
      ],
      policy
    )
    expect(patches).toHaveLength(1)
    expect(patches[0].path).toBe('src/index.css')
    expect(blocked).toContain('src/App.tsx')
  })

  it('explicit only edit src/index.css path', () => {
    const policy = parseEditConstraints('Only edit src/index.css')
    expect(policy.allowedPaths).toContain('src/index.css')
    expect(isPathAllowedByConstraints('src/App.tsx', policy).ok).toBe(false)
  })
})

// —— Scenario E: Follow-up chain state retention ——
describe('Adversarial E — follow-up chain (5 prompts) state retention', () => {
  it('accumulates changedFiles and diagnostics across resume merges', () => {
    const domainCtx = createFreshDomainRunContext(CALC_GREENFIELD)
    let state = mergeProjectStateForFollowUpResume(undefined, {
      id: 'r1',
      changedFiles: ['src/App.tsx'],
      lastDiagnostics: [],
    } as AgentRun, domainCtx)

    const prompts = [
      'tweak padding',
      'fix divide by zero',
      'dark mode toggle',
      'bigger buttons',
      'keyboard support',
    ]

    for (let i = 0; i < prompts.length; i++) {
      state = mergeRunProjectState(state, {
        changedFiles: [`src/components/Part${i}.tsx`],
        ...(i === 2
          ? {
              lastDiagnostics: [
                {
                  id: 'e1',
                  severity: 'error',
                  message: 'TS2322',
                  source: 'build',
                  raw: '',
                  file: 'src/App.tsx',
                },
              ],
            }
          : {}),
      })
      const run = buildFollowUpResumeRun({
        run: {
          id: 'r1',
          status: 'completed',
          changedFiles: state.changedFiles,
          lastDiagnostics: state.lastDiagnostics,
          projectState: state,
          objective: followUp(CALC_GREENFIELD, prompts[i]!),
        } as AgentRun,
        followUpMessage: prompts[i]!,
      })
      state = run.projectState!
      expect(run.objective).toContain(prompts[i]!)
    }

    expect(state.changedFiles.length).toBeGreaterThanOrEqual(6)
    expect(state.lastDiagnostics.length).toBeGreaterThanOrEqual(1)
    expect(state.appIntent).toBe(domainCtx.appIntent)
  })

  it('re-routes domain context each follow-up (not frozen greenfield)', () => {
    let ctx = createFreshDomainRunContext(CALC_GREENFIELD)
    expect(ctx.runStartedAsGreenfield).toBe(true)
    const msg = 'Change only the header text color'
    const obj = followUp(CALC_GREENFIELD, msg)
    ctx = refreshDomainRunContext(obj, ctx)
    expect(isEffectiveGreenfieldCreate(obj)).toBe(false)
    expect(
      shouldEnforceFullOutcomeChecklist({ objective: obj, domainCtx: ctx })
    ).toBe(false)
  })
})

// —— Completion gate: unresolved TS errors ——
describe('Completion gate rejects unresolved TS errors', () => {
  const baseVerification = {
    taskStatus: 'met' as const,
    checks: [],
    missingRequired: [] as string[],
  }

  it('greenfield gate fails when buildPassed is false', () => {
    expect(
      isGreenfieldOutcomeSatisfied({
        runStartedAsGreenfield: true,
        technical: {
          buildPassed: false,
          previewRunning: true,
          diagnosticsClear: false,
          patchesApplied: true,
        },
        taskVerification: baseVerification,
        changedFilesCount: 3,
      })
    ).toBe(false)
  })

  it('greenfield gate fails when diagnosticsClear is false', () => {
    expect(
      isGreenfieldOutcomeSatisfied({
        runStartedAsGreenfield: true,
        technical: {
          buildPassed: true,
          previewRunning: true,
          diagnosticsClear: false,
          patchesApplied: true,
        },
        taskVerification: baseVerification,
        changedFilesCount: 3,
      })
    ).toBe(false)
  })

  it('hard requirement failures still block (non-soft ids)', () => {
    expect(isSoftVerificationCheckId('generic_no_todo_markers')).toBe(false)
    expect(
      isGreenfieldOutcomeSatisfied({
        runStartedAsGreenfield: true,
        technical: {
          buildPassed: true,
          previewRunning: true,
          diagnosticsClear: true,
          patchesApplied: true,
        },
        taskVerification: {
          taskStatus: 'failed',
          checks: [
            {
              id: 'generic_no_todo_markers',
              label: 'no todos',
              required: true,
              passed: false,
            },
          ],
          missingRequired: ['no todos'],
        },
        changedFilesCount: 3,
      })
    ).toBe(false)
  })

  it('uses current objective for greenfield gate (follow-up is not greenfield)', () => {
    expect(shouldUseGreenfieldOutcomeGate(CALC_GREENFIELD)).toBe(true)
    expect(
      shouldUseGreenfieldOutcomeGate(
        followUp(CALC_GREENFIELD, 'Change only button colors')
      )
    ).toBe(false)
  })
})

describe('Phase 2 — projectState operational', () => {
  it('routing respects prior changed files on follow-up', () => {
    const ctx = resolveDomainRunContextWithState(
      followUp(CALC_GREENFIELD, 'Change only button colors'),
      {
        productIntent: 'app',
        appIntent: 'generic_react_app',
        changedFiles: ['src/components/CalcButton.tsx', 'src/index.css'],
        createdFiles: [],
        lastDiagnostics: [],
        updatedAt: Date.now(),
      }
    )
    expect(ctx.broadUiRebuild).toBe(false)
  })

  it('persists auth constraint across prompts', () => {
    const paths = ['src/contexts/AuthContext.tsx', 'src/components/Reminders.tsx']
    const p1 = resolveConstraintsWithProjectState('Do not touch auth', undefined, {
      extraPaths: paths,
    })
    const p2 = resolveConstraintsWithProjectState(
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
          forbiddenPaths: p1.forbiddenPaths,
          kinds: p1.kinds,
          uiOnly: p1.uiOnly,
          cssOnly: p1.cssOnly,
          summary: p1.summary,
        },
      },
      { extraPaths: paths }
    )
    expect(p2.forbiddenPaths).toContain('src/contexts/AuthContext.tsx')
  })
})

describe('Phase 2 — App.tsx deprioritized', () => {
  it('pickBroadUiFocusPath prefers Button component', () => {
    const path = pickBroadUiFocusPath({
      allowedEditFiles: ['src/App.tsx', 'src/components/Button.tsx', 'src/index.css'],
      planPaths: ['src/components/Button.tsx'],
    })
    expect(path).toBe('src/components/Button.tsx')
  })
})
