import type {
  AgentRun,
  AgentRunSummary,
  RunOverallStatus,
  RunSummaryError,
  StructuredDiagnostic,
} from '@/types/agent-run'
import { isActiveAutonomousRun, isTerminalRunStatus } from '@/lib/agent/run-status-sync'

export interface RunSummaryContext {
  projectPath?: string | null
  runBudgetLabel?: string
}

export interface RunFileInventory {
  filesCreated: string[]
  filesModified: string[]
  filesWithErrors: string[]
}

const BUILD_CMD_RE =
  /(?:npm run build|npm run dev|npx tsc|tsc --noEmit|vite build|npm install|npm ci)/i

const REPO_PATH_RE =
  /(?:^|[\s('"`])([\w@./-]+\.(?:tsx|ts|jsx|js|css|json|md|mjs|cjs))(?:[:\s'"`)]|$)/gi

function unique(arr: string[]): string[] {
  return [...new Set(arr)]
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').trim()
}

function isRepoRelativePath(p: string): boolean {
  const n = normalizePath(p)
  if (!n || n.startsWith('http')) return false
  if (n.includes('..')) return false
  return n.includes('/') || /\.[a-z0-9]+$/i.test(n)
}

function addPath(target: Set<string>, raw: string | undefined): void {
  const n = normalizePath(raw ?? '')
  if (n && isRepoRelativePath(n)) target.add(n)
}

/** Paths the planner marked as new files (including pre-loop disk creates). */
export function collectPlanCreatedPaths(run: AgentRun): string[] {
  const out = new Set<string>()
  const plan = run.plan
  if (!plan) return []

  for (const p of plan.fileClassification?.createNewFiles ?? []) {
    addPath(out, p)
  }
  for (const f of plan.filesLikelyChanged ?? []) {
    if (f.newFile) addPath(out, f.path)
  }
  return [...out].sort()
}

function collectPlanAndExecutionPaths(run: AgentRun): Set<string> {
  const out = new Set<string>()
  const plan = run.plan
  if (plan) {
    for (const p of plan.fileClassification?.editExistingFiles ?? []) addPath(out, p)
    for (const p of plan.fileClassification?.readExistingFiles ?? []) addPath(out, p)
    for (const f of plan.filesLikelyChanged ?? []) addPath(out, f.path)
    for (const step of plan.steps ?? []) {
      for (const p of step.files ?? []) addPath(out, p)
    }
  }
  for (const step of run.executionPlan ?? []) {
    for (const p of step.files ?? []) addPath(out, p)
  }
  for (const p of run.relatedFiles ?? []) addPath(out, p)
  return out
}

function collectDiagnosticFilePaths(diagnostics: StructuredDiagnostic[]): string[] {
  const out = new Set<string>()
  for (const d of diagnostics) {
    if (d.severity === 'error' && d.file) addPath(out, d.file)
  }
  return [...out].sort()
}

function extractPathsFromStreamLog(run: AgentRun): string[] {
  const out = new Set<string>()
  for (const entry of run.streamLog ?? []) {
    let m: RegExpExecArray | null
    REPO_PATH_RE.lastIndex = 0
    while ((m = REPO_PATH_RE.exec(entry.message)) !== null) {
      addPath(out, m[1])
    }
  }
  return [...out]
}

/** Every path touched or referenced during the run. */
export function collectAllRunReferencedPaths(run: AgentRun): Set<string> {
  const out = new Set<string>()

  for (const patch of run.patches) addPath(out, patch.path)
  for (const p of run.changedFiles ?? []) addPath(out, p)
  for (const p of run.appliedEdits ?? []) addPath(out, p)
  for (const p of collectPlanCreatedPaths(run)) addPath(out, p)
  for (const p of collectPlanAndExecutionPaths(run)) addPath(out, p)
  for (const p of collectDiagnosticFilePaths(run.lastDiagnostics)) addPath(out, p)
  for (const retry of run.retryHistory ?? []) {
    for (const p of collectDiagnosticFilePaths(retry.diagnostics)) addPath(out, p)
  }
  for (const p of extractPathsFromStreamLog(run)) addPath(out, p)

  for (const cp of run.checkpoints ?? []) {
    for (const snap of cp.fileSnapshots ?? []) addPath(out, snap.path)
  }

  return out
}

export function classifyRunFiles(run: AgentRun): RunFileInventory {
  const created = new Set<string>()

  for (const p of collectPlanCreatedPaths(run)) created.add(p)

  for (const patch of run.patches) {
    const path = normalizePath(patch.path)
    if (!path) continue
    if (patch.action === 'create' || !(patch.beforeContent ?? '').trim()) {
      created.add(path)
    }
  }

  const errorPaths = new Set<string>()
  for (const p of collectDiagnosticFilePaths(run.lastDiagnostics)) errorPaths.add(p)
  for (const retry of run.retryHistory ?? []) {
    for (const p of collectDiagnosticFilePaths(retry.diagnostics)) errorPaths.add(p)
  }

  const touched = collectAllRunReferencedPaths(run)
  const modified = new Set<string>()

  for (const p of touched) {
    if (created.has(p)) continue
    modified.add(p)
  }

  // Error-only files (e.g. created on disk, edit failed, still in diagnostics)
  for (const p of errorPaths) {
    if (!created.has(p) && !modified.has(p)) {
      modified.add(p)
    }
  }

  const filesWithErrors = [...errorPaths].sort()

  return {
    filesCreated: [...created].sort(),
    filesModified: [...modified].sort(),
    filesWithErrors,
  }
}

/** @deprecated Use classifyRunFiles */
export function splitCreatedAndModifiedFiles(run: AgentRun): {
  filesCreated: string[]
  filesModified: string[]
} {
  const { filesCreated, filesModified } = classifyRunFiles(run)
  return { filesCreated, filesModified }
}

export function formatResolvedProviderLabel(
  provider: AgentRun['resolvedProvider'] | undefined
): string | null {
  if (!provider) return null
  switch (provider) {
    case 'gemini':
      return 'Gemini Cloud Boost'
    case 'openrouter':
      return 'OpenRouter'
    case 'groq':
      return 'Groq'
    case 'anthropic':
      return 'Anthropic Claude'
    case 'ollama':
      return 'Ollama Local'
    default:
      return provider
  }
}

function resolveFinalBuildCommand(commands: string[]): string | null {
  let last: string | null = null
  for (const cmd of commands) {
    if (BUILD_CMD_RE.test(cmd)) last = cmd
  }
  return last
}

function toSummaryErrors(diagnostics: StructuredDiagnostic[]): RunSummaryError[] {
  return diagnostics
    .filter((d) => d.severity === 'error')
    .slice(0, 12)
    .map((d) => ({
      message: d.message,
      file: d.file,
      line: d.line,
      column: d.column,
      tsCode: d.tsCode,
    }))
}

function isProviderBlockedRun(run: AgentRun): boolean {
  const stepId = run.pendingApproval?.stepId
  return (
    run.status === 'waiting_user' &&
    (stepId === 'cloud_rate_limit' ||
      stepId === 'gemini_rate_limit' ||
      stepId === 'provider_error' ||
      stepId === 'openrouter_model_unavailable')
  )
}

function isRepoOrIndexIssue(run: AgentRun, projectPath: string | null): boolean {
  if (!projectPath) return true
  const haystack = `${run.error ?? ''}\n${run.terminalSnippet ?? ''}`.toLowerCase()
  return (
    /scan project|repo not linked|not linked|index.*(?:missing|stale|empty)|project folder/i.test(
      haystack
    ) || /no repo|link.*folder/i.test(haystack)
  )
}

export function resolveRunOverallStatus(run: AgentRun): RunOverallStatus {
  if (run.status === 'waiting_user' || run.status === 'failed_needs_user') {
    return 'needs_user_help'
  }
  if (isActiveAutonomousRun(run.status)) return 'still_running'
  if (!isTerminalRunStatus(run.status)) return 'still_running'

  const buildPassed = run.technicalStatus?.buildPassed === true
  const errors = run.lastDiagnostics.filter((d) => d.severity === 'error').length
  const diagnosticsClear = run.technicalStatus?.diagnosticsClear ?? errors === 0

  const taskStatus = run.taskVerification?.taskStatus ?? run.taskStatus
  const needsUiFix =
    taskStatus === 'needs_ui_fix' ||
    (taskStatus === 'failed_verification' &&
      (run.status === 'completed_partial' || run.status === 'verification_failed'))
  if (needsUiFix) return 'needs_ui_fix'

  if (
    (run.status === 'completed' || run.status === 'preview_ready') &&
    buildPassed &&
    diagnosticsClear &&
    taskStatus !== 'partially_met' &&
    taskStatus !== 'failed_verification'
  ) {
    return 'success'
  }
  if (run.status === 'cancelled' || run.status === 'paused') return 'needs_user_help'
  return 'failed'
}

function inferWhatBlaiDid(
  run: AgentRun,
  filesCreated: string[],
  filesModified: string[],
  filesWithErrors: string[]
): string[] {
  if (run.completionSummary?.whatChanged?.length) {
    return run.completionSummary.whatChanged.slice(0, 8)
  }

  const bullets: string[] = []
  if (run.plan?.summary?.trim()) bullets.push(run.plan.summary.trim())
  if (filesCreated.length) {
    bullets.push(`Created ${filesCreated.length} file${filesCreated.length === 1 ? '' : 's'}`)
  }
  if (filesModified.length) {
    bullets.push(`Modified ${filesModified.length} file${filesModified.length === 1 ? '' : 's'}`)
  }
  if (filesWithErrors.length) {
    bullets.push(`${filesWithErrors.length} file${filesWithErrors.length === 1 ? '' : 's'} with errors`)
  }
  const cmds = run.commandsRun.length
  if (cmds) bullets.push(`Ran ${cmds} shell command${cmds === 1 ? '' : 's'}`)
  if (run.technicalStatus?.buildPassed) bullets.push('Build verification passed')
  if (run.retryHistory.length) {
    bullets.push(`Retried after errors (${run.retryHistory.length} attempt(s))`)
  }
  if (run.reasoningSummary?.trim()) {
    const line = run.reasoningSummary.trim().split('\n')[0]
    if (line && !bullets.includes(line)) bullets.push(line.slice(0, 120))
  }
  if (!bullets.length) bullets.push('Run in progress')
  return unique(bullets).slice(0, 8)
}

export function inferNextRecommendedAction(
  run: AgentRun,
  ctx: RunSummaryContext,
  overallStatus: RunOverallStatus,
  buildPassed: boolean | null
): string {
  const projectPath = ctx.projectPath ?? null

  if (isProviderBlockedRun(run)) return 'Retry with Ollama Local'
  if (isRepoOrIndexIssue(run, projectPath)) return 'Scan project'
  if (overallStatus === 'needs_user_help' && run.pendingApproval?.message) {
    return run.pendingApproval.message.split('\n')[0]!.slice(0, 160)
  }
  if (overallStatus === 'needs_ui_fix') {
    const missing = run.taskVerification?.missingRequired ?? []
    if (missing.length) {
      return `Fix calculator UI: ${missing.slice(0, 3).join('; ')}`
    }
    return (
      'Add .calc-shell card, prominent .calc-display, .calc-grid with 4 columns, centered .calc-root, ' +
      'sized .calc-btn buttons, and @media rules in index.css'
    )
  }
  if (buildPassed === true && overallStatus === 'success') {
    return 'Open preview and test functionality'
  }

  const firstError = run.lastDiagnostics.find((d) => d.severity === 'error')
  if (firstError?.likelyFix?.trim()) return firstError.likelyFix.trim()
  if (firstError) {
    const loc = firstError.file
      ? `${firstError.file}${firstError.line != null ? `:${firstError.line}` : ''}`
      : 'build'
    return `Fix ${loc}: ${firstError.message.slice(0, 100)}`
  }

  if (run.completionSummary?.suggestedActions[0]) {
    return run.completionSummary.suggestedActions[0]
  }
  if (buildPassed === false) return 'Fix errors and re-run build'
  if (overallStatus === 'still_running') return 'Wait for the run to finish'
  return 'Review run output and retry if needed'
}

function buildHeadline(
  overallStatus: RunOverallStatus,
  filesCreated: string[],
  filesModified: string[],
  filesWithErrors: string[],
  buildLabel: AgentRunSummary['buildStatus']['label']
): string {
  const touched = filesCreated.length + filesModified.length + filesWithErrors.length
  const filePart =
    touched > 0
      ? `${filesCreated.length} created, ${filesModified.length} modified` +
        (filesWithErrors.length ? `, ${filesWithErrors.length} w/ errors` : '')
      : 'no file changes yet'
  switch (overallStatus) {
    case 'success':
      return `Success · ${filePart} · build ${buildLabel}`
    case 'failed':
      return `Failed · ${filePart} · build ${buildLabel}`
    case 'needs_user_help':
      return `Needs your input · ${filePart}`
    case 'still_running':
      return `Running · ${filePart}`
    case 'needs_ui_fix':
      return `Needs UI Fix · ${filePart} · build ${buildLabel}`
  }
}

export function deriveRunSummary(run: AgentRun, ctx: RunSummaryContext = {}): AgentRunSummary {
  const { filesCreated, filesModified, filesWithErrors } = classifyRunFiles(run)
  const commandsExecuted = unique(run.commandsRun).filter(Boolean)
  const finalCommand = resolveFinalBuildCommand(commandsExecuted)
  const technical = run.technicalStatus
  const buildPassed =
    technical?.buildPassed ??
    (run.completionSummary?.verification.buildPassed ?? null)
  const buildLabel: AgentRunSummary['buildStatus']['label'] =
    buildPassed === true ? 'passed' : buildPassed === false ? 'failed' : 'pending'
  const overallStatus = resolveRunOverallStatus(run)
  const errorsRemaining = toSummaryErrors(run.lastDiagnostics)
  const whatBlaiDid = inferWhatBlaiDid(run, filesCreated, filesModified, filesWithErrors)
  const nextRecommendedAction = inferNextRecommendedAction(run, ctx, overallStatus, buildPassed)
  const headline = buildHeadline(
    overallStatus,
    filesCreated,
    filesModified,
    filesWithErrors,
    buildLabel
  )

  return {
    overallStatus,
    updatedAt: Date.now(),
    headline,
    target: {
      projectPath: ctx.projectPath ?? null,
      provider: formatResolvedProviderLabel(run.resolvedProvider),
      model: run.resolvedModel ?? null,
      runBudget: ctx.runBudgetLabel ?? 'Standard run',
    },
    filesCreated,
    filesModified,
    filesWithErrors,
    commandsExecuted,
    buildStatus: {
      label: buildLabel,
      passed: buildPassed,
      finalCommand,
    },
    errorsRemaining,
    whatBlaiDid,
    nextRecommendedAction,
  }
}
