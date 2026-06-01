import { describe, it, expect } from 'vitest'
import { RunProgressTracker } from '@/lib/agent/progress-detector'
import {
  advanceRunEditStrategy,
  strategyLabel,
  type RunEditStrategyLevel,
} from '@/lib/agent/edit-strategy-escalation'
import {
  buildFollowUpResumeRun,
  canResumeRunWithFollowUp,
} from '@/lib/agent/run-follow-up'
import { extractPreviewHashRoutes } from '@/lib/agent/preview-verification/multi-route'
import type { AgentRun } from '@/types/agent-run'

describe('RunProgressTracker', () => {
  it('detects stall when diagnostics and file fingerprint unchanged', () => {
    const t = new RunProgressTracker()
    const snap = {
      diagnosticSignature: 'err:foo',
      fileFingerprint: 'src/App.tsx:abc',
      changedFileCount: 1,
    }
    t.record(snap)
    expect(t.isStalled()).toBe(false)
    t.record(snap)
    expect(t.isStalled()).toBe(true)
  })

  it('does not stall when file fingerprint changes', () => {
    const t = new RunProgressTracker()
    t.record({
      diagnosticSignature: 'err:foo',
      fileFingerprint: 'src/App.tsx:abc',
      changedFileCount: 1,
    })
    t.record({
      diagnosticSignature: 'err:foo',
      fileFingerprint: 'src/App.tsx:def',
      changedFileCount: 1,
    })
    expect(t.isStalled()).toBe(false)
  })
})

describe('advanceRunEditStrategy', () => {
  it('escalates surgical → full_regeneration → deterministic for calculator', () => {
    const obj = 'Build a calculator with a real keypad and equals button'
    let level: RunEditStrategyLevel = 'surgical'
    const a = advanceRunEditStrategy(level, obj)
    expect(a.next).toBe('full_regeneration')
    level = a.next
    const b = advanceRunEditStrategy(level, obj)
    expect(b.next).toBe('deterministic_template')
    expect(b.preferDeterministicTemplate).toBe(false)
    level = b.next
    const c = advanceRunEditStrategy(level, obj)
    expect(c.next).toBe('escalate')
    expect(strategyLabel(c.next)).toBe('Escalated to user')
  })
})

describe('run follow-up resume', () => {
  const baseRun: AgentRun = {
    id: 'r1',
    taskId: 't1',
    projectId: 'p1',
    sessionId: 's1',
    objective: 'Build calculator',
    status: 'failed_needs_user',
    approvalMode: 'auto_safe',
    attemptCount: 2,
    maxAttempts: 5,
    confidence: 40,
    uncertaintyThreshold: 45,
    relatedFiles: [],
    commandsRun: [],
    appliedEdits: [],
    checkpoints: [],
    retryHistory: [],
    taskMemory: {
      rejectedFixes: [],
      successfulPatterns: [],
      architectureNotes: [],
      userPreferences: [],
    },
    reasoningSummary: '',
    executionPlan: [],
    currentStepIndex: 0,
    streamLog: [],
    plan: null,
    patches: [],
    lastDiagnostics: [],
    terminalSnippet: '',
    startedAt: 1,
    updatedAt: 1,
    error: 'requirements missing',
    requirements: [{ id: 'old', label: 'Old', type: 'code', required: true }],
    verifierProfileId: 'calculator_upgrade',
    taskStatus: 'failed_verification',
    taskVerification: {
      profileId: 'calculator_upgrade',
      taskStatus: 'failed_verification',
      checks: [{ id: 'old', label: 'Old', required: true, passed: false }],
      missingRequired: ['Old'],
      technical: {
        patchesApplied: true,
        buildPassed: false,
        previewRunning: false,
        diagnosticsClear: false,
      },
    },
    completionSummary: {
      status: 'failed',
      finishedAt: 1,
      whatChanged: [],
      filesChanged: [],
      commandsRun: [],
      verification: {
        buildPassed: false,
        diagnosticsClear: false,
        warnings: 0,
        errorsRemaining: 1,
        devServerRunning: false,
        previewUpdated: false,
      },
      suggestedActions: [],
      commitMessage: 'fix: test',
      rawText: 'x',
    },
  }

  it('canResumeRunWithFollowUp for failed_needs_user', () => {
    expect(canResumeRunWithFollowUp(baseRun)).toBe(true)
    expect(canResumeRunWithFollowUp({ ...baseRun, status: 'running' })).toBe(false)
  })

  it('buildFollowUpResumeRun appends follow-up and clears stale verification state', () => {
    const resumed = buildFollowUpResumeRun({
      run: baseRun,
      followUpMessage: 'Add a clear button',
    })
    expect(resumed.status).toBe('retrying')
    expect(resumed.error).toBeUndefined()
    expect(resumed.objective).toContain('User follow-up:')
    expect(resumed.objective).toContain('clear button')
    expect(resumed.requirements).toBeUndefined()
    expect(resumed.verifierProfileId).toBeUndefined()
    expect(resumed.taskStatus).toBeUndefined()
    expect(resumed.taskVerification).toBeUndefined()
    expect(resumed.completionSummary).toBeUndefined()
  })
})

describe('extractPreviewHashRoutes', () => {
  it('extracts hash routes from objective', () => {
    const routes = extractPreviewHashRoutes('Open #/settings then go to #/dashboard')
    expect(routes).toContain('#/settings')
    expect(routes).toContain('#/dashboard')
  })
})
