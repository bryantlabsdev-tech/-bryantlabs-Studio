import { describe, expect, it, vi, beforeEach } from 'vitest'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import {
  getRunCreatedReactPolicyViolation,
  resolveFileEditPolicy,
} from '@/lib/agent/edit-policy-resolver'
import {
  formatEnhancementRoutingDiagnostic,
  isEnhancementIntent,
  isGreenfieldCalculatorIntent,
  isExistingCalculatorContractApp,
  resolveCalculatorTaskRouting,
} from '@/lib/agent/enhancement-intent'
import {
  runBroadUiDirectFileGeneration,
  shouldUseBroadUiDirectGenerationFirst,
  validateRawFileContent,
} from '@/lib/agent/broad-ui-direct-generation'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { buildCalculatorAppTsx } from '@/lib/agent/fallback-templates/calculator'

const ENHANCE_OBJECTIVE =
  'Enhance the existing calculator. Do NOT rebuild from scratch. Keep existing functionality and keep class names calc-shell, calc-display, calc-grid, calc-btn.'

const CREATE_FROM_SCRATCH =
  'Create a calculator app from scratch.'

const CREATE_WITH_CONTRACT =
  'Create a calculator app from scratch. Keep class names calc-shell, calc-display, calc-grid, calc-btn.'

const STARTING_NEW = 'Starting new calculator app'

const BUILD_OBJECTIVE =
  'Build a calculator app with keypad — replace placeholder app with production UI'

describe('greenfield vs enhancement classification', () => {
  it('Create a calculator app from scratch => broadUiRebuild, not enhancement', () => {
    expect(isGreenfieldCalculatorIntent(CREATE_FROM_SCRATCH)).toBe(true)
    expect(isEnhancementIntent(CREATE_FROM_SCRATCH)).toBe(false)
    expect(isBroadUiRebuildIntent(CREATE_FROM_SCRATCH)).toBe(true)
    const routing = resolveCalculatorTaskRouting(
      CREATE_FROM_SCRATCH,
      isBroadUiRebuildIntent(CREATE_FROM_SCRATCH)
    )
    expect(routing.enhancementIntent).toBe(false)
    expect(routing.broadUiRebuild).toBe(true)
    expect(routing.broadUiDirectGeneration).toBe(true)
    expect(resolveEditPolicy({ objective: CREATE_FROM_SCRATCH }).kind).toBe('broad_rebuild')
  })

  it('Starting new calculator app => broadUiRebuild, not enhancement', () => {
    expect(isEnhancementIntent(STARTING_NEW)).toBe(false)
    expect(isBroadUiRebuildIntent(STARTING_NEW)).toBe(true)
    const routing = resolveCalculatorTaskRouting(
      STARTING_NEW,
      isBroadUiRebuildIntent(STARTING_NEW)
    )
    expect(routing.broadUiDirectGeneration).toBe(true)
  })

  it('contract boilerplate with create from scratch does not force enhancement', () => {
    expect(isEnhancementIntent(CREATE_WITH_CONTRACT)).toBe(false)
    expect(isBroadUiRebuildIntent(CREATE_WITH_CONTRACT)).toBe(true)
    expect(resolveEditPolicy({ objective: CREATE_WITH_CONTRACT }).kind).toBe('broad_rebuild')
    expect(
      shouldUseBroadUiDirectGenerationFirst({
        editPolicy: resolveEditPolicy({ objective: CREATE_WITH_CONTRACT }),
        objective: CREATE_WITH_CONTRACT,
      })
    ).toBe(true)
  })

  it('Enhance existing calculator. Do not rebuild. => enhancement, not broad rebuild', () => {
    expect(isEnhancementIntent(ENHANCE_OBJECTIVE)).toBe(true)
    expect(isBroadUiRebuildIntent(ENHANCE_OBJECTIVE)).toBe(false)
    const routing = resolveCalculatorTaskRouting(
      ENHANCE_OBJECTIVE,
      isBroadUiRebuildIntent(ENHANCE_OBJECTIVE)
    )
    expect(routing.enhancementIntent).toBe(true)
    expect(routing.broadUiRebuild).toBe(false)
    expect(routing.broadUiDirectGeneration).toBe(false)
    expect(resolveEditPolicy({ objective: ENHANCE_OBJECTIVE }).kind).toBe(
      'iterative_enhancement'
    )
  })
})

describe('enhancement routing', () => {
  it('uses iterative_enhancement edit policy for enhance existing', () => {
    const policy = resolveEditPolicy({ objective: ENHANCE_OBJECTIVE })
    expect(policy.kind).toBe('iterative_enhancement')
    expect(policy.allowFullRewriteOnPath('src/App.tsx')).toBe(false)
  })

  it('forces surgicalRequired on App.tsx during enhancement', () => {
    const r = resolveFileEditPolicy({
      path: 'src/App.tsx',
      objective: ENHANCE_OBJECTIVE,
      beforeContent: buildCalculatorAppTsx(),
    })
    expect(r.selectedPolicy).toBe('surgicalRequired')
    expect(r.broadUiRebuild).toBe(false)
    expect(
      getRunCreatedReactPolicyViolation(r, { isEnhancementIntent: true })
    ).toBeNull()
  })

  it('run-created App.tsx uses fullContentOnly on greenfield without policy violation', () => {
    const r = resolveFileEditPolicy({
      path: 'src/App.tsx',
      runCreatedFiles: new Set(['src/App.tsx']),
      objective: CREATE_FROM_SCRATCH,
      beforeContent: '',
    })
    expect(r.selectedPolicy).toBe('fullContentOnly')
    expect(r.broadUiRebuild).toBe(true)
    expect(getRunCreatedReactPolicyViolation(r)).toBeNull()
  })

  it('broad UI rebuild on run-created App allows fullContent without violation', () => {
    const r = resolveFileEditPolicy({
      path: 'src/App.tsx',
      runCreatedFiles: new Set(['src/App.tsx']),
      objective: BUILD_OBJECTIVE,
      beforeContent: 'export default function App() { return <div /> }',
    })
    expect(r.selectedPolicy).toBe('fullContentOnly')
    expect(r.broadUiRebuild).toBe(true)
    expect(getRunCreatedReactPolicyViolation(r)).toBeNull()
  })

  it('emits required routing diagnostic', () => {
    expect(
      formatEnhancementRoutingDiagnostic({
        enhancementIntent: false,
        broadUiDirectGeneration: true,
      })
    ).toBe(
      'enhancementIntent=false broadUiDirectGeneration=true repairMode=none'
    )
  })
})

describe('runBroadUiDirectFileGeneration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not run broad-ui-direct-generation for enhancement prompts', async () => {
    const diagnostics: string[] = []
    const result = await runBroadUiDirectFileGeneration({
      project: { id: 'p1', name: 't', path: '/tmp' } as import('@/types').Project,
      sessionId: 's1',
      objective: ENHANCE_OBJECTIVE,
      allowedEditFiles: ['src/App.tsx', 'src/index.css'],
      settings: { model: 'test' } as import('@/types').AppSettings,
      approvalMode: 'auto',
      allowDiskApply: false,
      onStream: () => {},
      onDiagnostic: (m) => diagnostics.push(m),
    })
    expect(result.ok).toBe(false)
    expect(result.failureReason).toContain('enhancement_intent_skips')
  })

  it('allows broad direct generation for create from scratch', () => {
    expect(isEnhancementIntent(CREATE_FROM_SCRATCH)).toBe(false)
    const policy = resolveEditPolicy({ objective: CREATE_FROM_SCRATCH })
    expect(
      shouldUseBroadUiDirectGenerationFirst({
        editPolicy: policy,
        objective: CREATE_FROM_SCRATCH,
      })
    ).toBe(true)
  })
})

describe('preserve existing calculator App', () => {
  const workingApp = buildCalculatorAppTsx()

  it('recognizes contract calculator App', () => {
    expect(isExistingCalculatorContractApp(workingApp)).toBe(true)
  })

  it('rejects full-file direct gen replacement of working App during enhancement', () => {
    const v = validateRawFileContent(
      'src/App.tsx',
      'export default function App() { return <div /> }',
      ENHANCE_OBJECTIVE,
      workingApp
    )
    expect(v.ok).toBe(false)
  })
})
