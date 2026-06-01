import { describe, expect, it } from 'vitest'
import type { AgentPatch } from '@/types/agent'
import type { AgentRun } from '@/types/agent-run'
import type { AgentPlan } from '@/types/agent'
import {
  classifyRunFiles,
  collectPlanCreatedPaths,
  deriveRunSummary,
  resolveRunOverallStatus,
  splitCreatedAndModifiedFiles,
} from '@/lib/agent/run-summary-engine'

const NUMBER_BUTTON = 'src/components/NumberButton.tsx'

function baseRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'r1',
    taskId: 't1',
    projectId: 'p1',
    sessionId: 's1',
    objective: 'Build calculator',
    status: 'running',
    approvalMode: 'auto_safe',
    attemptCount: 1,
    maxAttempts: 3,
    confidence: 0.8,
    uncertaintyThreshold: 0.5,
    relatedFiles: [],
    commandsRun: [],
    appliedEdits: [],
    checkpoints: [],
    retryHistory: [],
    taskMemory: { successfulPatterns: [], rejectedFixes: [], architectureNotes: [], userPreferences: [] },
    reasoningSummary: '',
    executionPlan: [],
    currentStepIndex: 0,
    streamLog: [],
    plan: null,
    patches: [],
    lastDiagnostics: [],
    terminalSnippet: '',
    startedAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  }
}

describe('splitCreatedAndModifiedFiles', () => {
  it('separates create patches from edits', () => {
    const patches: AgentPatch[] = [
      {
        id: 'a',
        path: 'src/New.tsx',
        action: 'create',
        beforeContent: null,
        content: 'x',
        summary: 'new',
        reason: '',
        kind: 'create',
        uncertain: false,
      },
      {
        id: 'b',
        path: 'src/App.tsx',
        action: 'update',
        beforeContent: 'old',
        content: 'new',
        summary: 'edit',
        reason: '',
        kind: 'full_file',
        uncertain: false,
      },
    ]
    const run = baseRun({
      patches,
      changedFiles: ['src/New.tsx', 'src/App.tsx'],
    })
    const { filesCreated, filesModified } = splitCreatedAndModifiedFiles(run)
    expect(filesCreated).toEqual(['src/New.tsx'])
    expect(filesModified).toEqual(['src/App.tsx'])
  })
})

describe('resolveRunOverallStatus', () => {
  it('marks active runs as still running', () => {
    expect(resolveRunOverallStatus(baseRun({ status: 'editing' }))).toBe('still_running')
  })

  it('marks waiting_user as needs help', () => {
    expect(resolveRunOverallStatus(baseRun({ status: 'waiting_user' }))).toBe('needs_user_help')
  })

  it('marks needs_ui_fix when build passes but calculator layout verification failed', () => {
    expect(
      resolveRunOverallStatus(
        baseRun({
          status: 'completed_partial',
          technicalStatus: {
            patchesApplied: true,
            buildPassed: true,
            previewRunning: true,
            diagnosticsClear: true,
          },
          taskVerification: {
            profileId: 'calculator_upgrade',
            taskStatus: 'needs_ui_fix',
            checks: [],
            missingRequired: ['Keypad in CSS grid (not one row)'],
            technical: {
              patchesApplied: true,
              buildPassed: true,
              previewRunning: true,
              diagnosticsClear: true,
            },
          },
        })
      )
    ).toBe('needs_ui_fix')
  })

  it('marks completed with passing build as success', () => {
    expect(
      resolveRunOverallStatus(
        baseRun({
          status: 'completed',
          technicalStatus: {
            patchesApplied: true,
            buildPassed: true,
            previewRunning: true,
            diagnosticsClear: true,
          },
        })
      )
    ).toBe('success')
  })
})

describe('classifyRunFiles', () => {
  it('lists plan-scheduled creates even without patches', () => {
    const plan: AgentPlan = {
      summary: 'Calculator',
      steps: [],
      filesLikelyChanged: [{ path: NUMBER_BUTTON, reason: 'keypad', risk: 'low', newFile: true }],
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: [],
        createNewFiles: [NUMBER_BUTTON],
      },
      risks: [],
      approvalQuestion: '',
    }
    const inv = classifyRunFiles(baseRun({ plan, patches: [], changedFiles: [] }))
    expect(inv.filesCreated).toContain(NUMBER_BUTTON)
  })

  it('error in NumberButton appears in created or modified or filesWithErrors', () => {
    const plan: AgentPlan = {
      summary: 'Calculator',
      steps: [],
      filesLikelyChanged: [{ path: NUMBER_BUTTON, reason: 'keypad', risk: 'low', newFile: true }],
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: [],
        createNewFiles: [NUMBER_BUTTON],
      },
      risks: [],
      approvalQuestion: '',
    }
    const inv = classifyRunFiles(
      baseRun({
        plan,
        patches: [],
        lastDiagnostics: [
          {
            id: 'e1',
            file: NUMBER_BUTTON,
            line: 10,
            severity: 'error',
            message: 'TS1005: expected }',
            source: 'build',
            raw: '',
          },
        ],
      })
    )
    const listed = [...inv.filesCreated, ...inv.filesModified, ...inv.filesWithErrors]
    expect(listed).toContain(NUMBER_BUTTON)
    expect(collectPlanCreatedPaths(baseRun({ plan }))).toContain(NUMBER_BUTTON)
  })

  it('diagnostic-only path lands in filesWithErrors and filesModified', () => {
    const inv = classifyRunFiles(
      baseRun({
        lastDiagnostics: [
          {
            id: 'e1',
            file: NUMBER_BUTTON,
            severity: 'error',
            message: 'parse error',
            source: 'build',
            raw: '',
          },
        ],
      })
    )
    expect(inv.filesWithErrors).toContain(NUMBER_BUTTON)
    expect(inv.filesModified).toContain(NUMBER_BUTTON)
  })
})

describe('deriveRunSummary', () => {
  it('suggests preview when build passed', () => {
    const summary = deriveRunSummary(
      baseRun({
        status: 'completed',
        commandsRun: ['npm install', 'npm run build'],
        technicalStatus: {
          patchesApplied: true,
          buildPassed: true,
          previewRunning: true,
          diagnosticsClear: true,
        },
      }),
      { projectPath: '/tmp/calc', runBudgetLabel: 'Fast run' }
    )
    expect(summary.overallStatus).toBe('success')
    expect(summary.buildStatus.finalCommand).toBe('npm run build')
    expect(summary.nextRecommendedAction).toBe('Open preview and test functionality')
    expect(summary.target.projectPath).toBe('/tmp/calc')
  })

  it('suggests Ollama when provider is blocked', () => {
    const summary = deriveRunSummary(
      baseRun({
        status: 'waiting_user',
        pendingApproval: { stepId: 'cloud_rate_limit', message: 'Rate limited' },
      }),
      { projectPath: '/tmp/calc' }
    )
    expect(summary.overallStatus).toBe('needs_user_help')
    expect(summary.nextRecommendedAction).toBe('Retry with Ollama Local')
  })

  it('suggests scan when project path missing', () => {
    const summary = deriveRunSummary(baseRun({ status: 'failed', error: 'Repo not linked' }), {})
    expect(summary.nextRecommendedAction).toBe('Scan project')
  })
})
