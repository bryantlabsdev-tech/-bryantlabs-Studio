import type {
  AgentProviderOverride,
  AgentRunApprovalSummary,
  AgentRunCompletionFile,
  AgentRunCompletionStatus,
  AgentRunCompletionSummary,
  AgentRunTaskVerificationSummary,
  AgentRunVerificationSummary,
  AgentRunStatus,
  RunApprovalMode,
  StructuredDiagnostic,
} from '@/types/agent-run'
import type { RunTechnicalStatus, TaskVerificationResult } from '@/lib/agent/task-verification/types'

function unique<T>(arr: T[]): T[] {
  return [...new Set(arr)]
}

function buildCommitMessage(input: {
  objective: string
  status: AgentRunCompletionStatus
  whatChanged: string[]
}): string {
  const obj = input.objective.trim()
  const lower = obj.toLowerCase()

  const type =
    lower.includes('fix') ||
    lower.includes('error') ||
    lower.includes('validation') ||
    input.status === 'failed' ||
    input.status === 'verification_failed'
      ? 'fix'
      : lower.includes('add') ||
          lower.includes('update') ||
          lower.includes('rebuild') ||
          input.status === 'completed' ||
          input.status === 'completed_with_warnings'
        ? 'feat'
        : 'chore'

  const source = input.whatChanged[0] ?? obj
  const cleaned = source
    .replace(/^Updated\s+/i, '')
    .replace(/^Rebuilt\s+/i, '')
    .replace(/^Added\s+/i, '')
    .replace(/^Fixed\s+/i, '')
    .replace(/^Preserved\s+/i, '')
    .replace(/\.$/, '')
    .trim()

  const words = cleaned.split(/[\s:]+/).filter(Boolean).slice(0, 6)
  const phrase = words.join(' ')

  const final = `${type}: ${phrase || 'agent changes'}`
  return final.length > 64 ? final.slice(0, 61).trimEnd() + '…' : final
}

function inferWhatChanged(input: {
  objective: string
  changedFiles: string[]
  taskVerification?: TaskVerificationResult
}): string[] {
  if (input.taskVerification?.taskStatus === 'requirements_met') {
    const passed = input.taskVerification.checks
      .filter((c) => c.passed)
      .map((c) => c.label)
      .slice(0, 5)
    if (passed.length) return passed
  }

  if (!input.changedFiles.length) {
    return ['No edits reached disk']
  }

  const obj = input.objective.toLowerCase()
  const files = input.changedFiles.map((f) => f.toLowerCase())
  const out: string[] = []
  const appTsx = files.some((f) => /app\.tsx$/.test(f))
  const css = files.some((f) => f.endsWith('.css'))
  const keyboard = obj.includes('keyboard') || obj.includes('shortcut')

  if (keyboard) out.push('Added keyboard support')
  if (css) out.push('Updated styles')
  if (appTsx) out.push('Updated main app layout and controls')
  if (!out.length) out.push('Files updated on disk')
  return unique(out).slice(0, 5)
}

function resolveCompletionStatus(input: {
  runStatus: AgentRunStatus
  warnings: number
  taskVerification?: TaskVerificationResult
  /**
   * The run engine accepted a working app (build + preview healthy) despite
   * strict DOM heuristics not passing. Show success-with-warnings rather than a
   * false FAILED/verification_failed.
   */
  acceptedWithWarnings?: boolean
}): AgentRunCompletionStatus {
  if (input.runStatus === 'cancelled' || input.runStatus === 'paused') return 'cancelled'
  if (input.runStatus === 'failed' || input.runStatus === 'failed_needs_user') return 'failed'
  if (input.runStatus === 'verification_failed') return 'verification_failed'
  if (input.runStatus === 'completed_partial') return 'completed_partial'

  // A working, building, preview-ready app is success. When the engine accepted
  // it with soft-DOM warnings, never downgrade to verification_failed.
  if (
    input.acceptedWithWarnings &&
    (input.runStatus === 'completed' || input.runStatus === 'preview_ready')
  ) {
    return 'completed_with_warnings'
  }
  if (input.runStatus === 'preview_ready') {
    return input.warnings > 0 ? 'completed_with_warnings' : 'completed'
  }

  const task = input.taskVerification?.taskStatus
  if (task === 'failed_verification') return 'verification_failed'
  if (task === 'needs_ui_fix') return 'completed_partial'
  if (task === 'partially_met') return 'completed_partial'
  if (task === 'requirements_met' || task === 'not_applicable') {
    return input.warnings > 0 ? 'completed_with_warnings' : 'completed'
  }
  if (input.runStatus === 'completed') {
    // Run marked completed but task verification disagrees — never show a false “Completed”.
    return task === 'partially_met' ? 'completed_partial' : 'verification_failed'
  }
  return 'failed'
}

function statusHeadline(
  status: AgentRunCompletionStatus,
  taskStatus?: TaskVerificationResult['taskStatus']
): string {
  switch (status) {
    case 'completed':
      return 'Completed'
    case 'completed_with_warnings':
      return 'Completed (with warnings)'
    case 'completed_partial':
      return taskStatus === 'needs_ui_fix' ? 'Needs UI Fix' : 'Partial completion'
    case 'verification_failed':
      return 'Verification failed'
    case 'cancelled':
      return 'Cancelled'
    case 'failed':
      return 'Failed'
  }
}

function inferSuggestedActions(input: {
  status: AgentRunCompletionStatus
  verification: AgentRunVerificationSummary
  taskVerification?: AgentRunTaskVerificationSummary
}): string[] {
  const actions: string[] = []
  if (input.status === 'completed' || input.status === 'completed_with_warnings') {
    if (input.verification.previewUpdated) actions.push('Open Preview')
    actions.push('Review updated files in the editor')
    actions.push('Commit changes')
  } else if (input.status === 'completed_partial' || input.status === 'verification_failed') {
    actions.push('Open Preview and compare with the request')
    if (input.taskVerification?.taskStatus === 'needs_ui_fix') {
      const missing = input.taskVerification.missingRequired
      if (missing.length) {
        actions.unshift(`Fix calculator UI: ${missing.slice(0, 3).join('; ')}`)
      } else {
        actions.unshift(
          'Add .calc-shell, .calc-display, .calc-grid (4 columns), center .calc-root, size .calc-btn, and @media CSS'
        )
      }
    } else if (input.taskVerification?.missingRequired.length) {
      actions.push(`Fix: ${input.taskVerification.missingRequired[0]}`)
    }
    actions.push('Re-run agent with the same task')
    actions.push('Edit App.tsx manually if needed')
  } else if (input.status === 'failed') {
    actions.push('Open Diagnostics panel')
    actions.push('Fix errors and re-run build')
  } else {
    actions.push('Review what was pending')
  }
  return actions.slice(0, 5)
}

function computeFilesChanged(
  changedFiles: string[],
  changedLinesByPath?: Map<string, number>
): AgentRunCompletionFile[] {
  return unique(changedFiles)
    .filter(Boolean)
    .map((path) => ({
      path,
      changedLines: changedLinesByPath?.get(path) ?? null,
    }))
}

function toTaskVerificationSummary(
  tv?: TaskVerificationResult
): AgentRunTaskVerificationSummary | undefined {
  if (!tv || tv.taskStatus === 'not_applicable') return undefined
  return {
    taskStatus: tv.taskStatus,
    missingRequired: tv.missingRequired,
    checks: tv.checks.map((c) => ({
      id: c.id,
      label: c.label,
      passed: c.passed,
      required: c.required,
      detail: c.detail,
    })),
  }
}

export function buildRunCompletionSummary(input: {
  runStatus: AgentRunStatus
  objective: string
  changedFiles: string[]
  commandsRun: string[]
  diagnostics: StructuredDiagnostic[]
  approvalMode: RunApprovalMode
  patchesApproved: number
  patchesRejected: number
  patchesApplied: number
  previewUpdated: boolean
  devServerRunning: boolean
  changedLinesByPath?: Map<string, number>
  technicalStatus?: RunTechnicalStatus
  taskVerification?: TaskVerificationResult
  shadowDomSummary?: string
  shadowLayoutChanged?: boolean
  selectedProviderOverride?: AgentProviderOverride
  resolvedProvider?: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic'
  resolvedModel?: string
  routingReason?: string
  /** Non-fatal notices (e.g. optional provider timeouts after core success). */
  notices?: string[]
  /**
   * Engine accepted a working app (build + preview healthy) despite strict DOM
   * heuristics — surface as success-with-warnings, not a failure.
   */
  acceptedWithWarnings?: boolean
}): AgentRunCompletionSummary {
  const errorsRemaining = input.diagnostics.filter((d) => d.severity === 'error').length
  const diagnosticWarnings = input.diagnostics.filter((d) => d.severity === 'warning').length
  const notices = unique(input.notices ?? []).filter(Boolean)
  const warnings = diagnosticWarnings + notices.length
  const technical = input.technicalStatus ?? {
    patchesApplied: input.changedFiles.length > 0,
    buildPassed:
      input.runStatus === 'paused' ||
      input.runStatus === 'completed' ||
      input.runStatus === 'completed_partial' ||
      input.runStatus === 'preview_ready',
    previewRunning: input.devServerRunning,
    diagnosticsClear: errorsRemaining === 0,
  }

  const verification: AgentRunVerificationSummary = {
    buildPassed: technical.buildPassed,
    diagnosticsClear: technical.diagnosticsClear,
    warnings,
    errorsRemaining,
    devServerRunning: technical.previewRunning,
    previewUpdated: input.previewUpdated,
    shadowDomSummary: input.shadowDomSummary,
    shadowLayoutChanged: input.shadowLayoutChanged,
  }

  const taskVerification = toTaskVerificationSummary(input.taskVerification)
  const status = resolveCompletionStatus({
    runStatus: input.runStatus,
    warnings,
    taskVerification: input.taskVerification,
    acceptedWithWarnings: input.acceptedWithWarnings,
  })

  const whatChanged = inferWhatChanged({
    objective: input.objective,
    changedFiles: input.changedFiles,
    taskVerification: input.taskVerification,
  })

  const filesChanged = computeFilesChanged(input.changedFiles, input.changedLinesByPath)
  const commandsRun = unique(input.commandsRun).slice(-10)

  const approval: AgentRunApprovalSummary | undefined =
    input.approvalMode === 'review_first'
      ? {
          mode: input.approvalMode,
          patchesApproved: input.patchesApproved,
          patchesRejected: input.patchesRejected,
          patchesApplied: input.patchesApplied,
        }
      : undefined

  const commitMessage = buildCommitMessage({ objective: input.objective, status, whatChanged })
  const suggestedActions = inferSuggestedActions({ status, verification, taskVerification })

  const rawTextLines: string[] = []
  rawTextLines.push(statusHeadline(status, input.taskVerification?.taskStatus))
  rawTextLines.push('')
  rawTextLines.push('What changed:')
  for (const t of whatChanged) rawTextLines.push(`- ${t}`)
  rawTextLines.push('')
  rawTextLines.push('Files changed:')
  for (const f of filesChanged.slice(0, 12)) {
    rawTextLines.push(`- ${f.path}${typeof f.changedLines === 'number' ? ` (±${f.changedLines} lines)` : ''}`)
  }
  rawTextLines.push('')
  rawTextLines.push('Technical verification:')
  rawTextLines.push(`- Patches applied: ${technical.patchesApplied ? 'yes' : 'no'}`)
  rawTextLines.push(`- Build: ${verification.buildPassed ? 'passed' : 'failed'}`)
  rawTextLines.push(`- Dev server: ${verification.devServerRunning ? 'running' : 'not running'}`)
  rawTextLines.push(`- Preview: ${verification.previewUpdated ? 'updated' : 'not updated'}`)
  rawTextLines.push(
    `- Diagnostics: ${verification.diagnosticsClear ? 'clear' : `${verification.errorsRemaining} error(s)`}`
  )
  if (verification.shadowDomSummary) {
    rawTextLines.push(`- Shadow DOM: ${verification.shadowDomSummary}`)
  }
  if (notices.length) {
    rawTextLines.push('')
    rawTextLines.push('Warnings:')
    for (const n of notices.slice(0, 6)) rawTextLines.push(`- ${n}`)
  }
  const isSuccessStatus =
    status === 'completed' || status === 'completed_with_warnings'

  if (taskVerification) {
    rawTextLines.push('')
    rawTextLines.push('Task verification:')
    for (const c of taskVerification.checks.slice(0, 14)) {
      const mark = c.passed ? '✅' : '❌'
      rawTextLines.push(`${mark} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`)
    }
    if (taskVerification.missingRequired.length && isSuccessStatus) {
      // App works (build + preview) — these strict checks did not pass but are
      // not blocking. Surface as soft notes, not red blockers.
      rawTextLines.push('')
      rawTextLines.push('Soft checks (not blocking):')
      for (const m of taskVerification.missingRequired.slice(0, 8)) {
        rawTextLines.push(`- ${m}`)
      }
    }
  }

  // Real blockers — only for genuine failures, kept distinct from warnings.
  if (!isSuccessStatus && status !== 'cancelled') {
    const blockers: string[] = []
    if (verification.errorsRemaining > 0) {
      blockers.push(`${verification.errorsRemaining} build/type error(s) remaining`)
    }
    if (!verification.buildPassed) blockers.push('Build did not pass')
    for (const m of taskVerification?.missingRequired.slice(0, 8) ?? []) {
      blockers.push(m)
    }
    if (blockers.length) {
      rawTextLines.push('')
      rawTextLines.push('Blockers:')
      for (const b of unique(blockers).slice(0, 10)) rawTextLines.push(`- ${b}`)
    }
  }
  if (approval) {
    rawTextLines.push('')
    rawTextLines.push('Approval:')
    rawTextLines.push(`- Patches approved: ${approval.patchesApproved}`)
    rawTextLines.push(`- Patches rejected: ${approval.patchesRejected}`)
    rawTextLines.push(`- Patches applied: ${approval.patchesApplied}`)
  }
  if (input.resolvedProvider || input.resolvedModel || input.routingReason) {
    rawTextLines.push('')
    rawTextLines.push('Provider used:')
    const providerLabel =
      input.resolvedProvider === 'gemini'
        ? 'Gemini Cloud Boost'
        : input.resolvedProvider === 'openrouter'
          ? 'OpenRouter'
          : input.resolvedProvider === 'groq'
            ? 'Groq'
            : input.resolvedProvider === 'anthropic'
              ? 'Anthropic Claude'
            : 'Local Ollama'
    rawTextLines.push(`- ${providerLabel}`)
    if (input.resolvedModel) rawTextLines.push(`Model: ${input.resolvedModel}`)
    if (input.routingReason) rawTextLines.push(`Reason: ${input.routingReason}`)
  }
  rawTextLines.push('')
  rawTextLines.push('Suggested next action:')
  for (const a of suggestedActions.slice(0, 4)) rawTextLines.push(`- ${a}`)
  rawTextLines.push('')
  rawTextLines.push(`Commit: ${commitMessage}`)

  return {
    finishedAt: Date.now(),
    status,
    whatChanged,
    filesChanged,
    commandsRun,
    verification,
    taskVerification,
    approval,
    suggestedActions,
    commitMessage,
    providerSummary: {
      selectedProviderOverride: input.selectedProviderOverride,
      resolvedProvider: input.resolvedProvider,
      resolvedModel: input.resolvedModel,
      routingReason: input.routingReason,
    },
    rawText: rawTextLines.join('\n'),
  }
}
