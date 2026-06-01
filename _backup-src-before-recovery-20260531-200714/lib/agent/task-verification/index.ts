import { buildUiFixRepairPrompt } from '@/lib/agent/calculator-ui-contract'
import {
  detectVerifierProfile,
  resolveVerifierProfileForObjective,
} from '@/lib/agent/task-verification/requirements'
import { findPackByProfileId } from '@/lib/agent/domain-packs'
import { calculatorClassesPresent } from '@/lib/agent/preview-verification/calculator-dom-metrics'
import { verifyPreviewDom } from '@/lib/agent/task-verification/preview-dom'
import { evaluateCalculatorStaticFallback } from '@/lib/agent/task-verification/preview-dom-calculator'
import type {
  TaskOutcomeStatus,
  TaskRequirementCheck,
  TaskVerificationContext,
  TaskVerificationResult,
} from '@/lib/agent/task-verification/types'

export type {
  TaskRequirement,
  TaskRequirementCheck,
  TaskOutcomeStatus,
  TaskVerificationResult,
  TaskVerifierProfileId,
  RunTechnicalStatus,
} from '@/lib/agent/task-verification/types'

export {
  detectVerifierProfile,
  extractTaskRequirements,
  resolveVerifierProfileForObjective,
} from '@/lib/agent/task-verification/requirements'
export {
  resolveLockedTaskType,
  resolveSelectedVerifier,
  selectedVerifierLogLine,
  isNotesImplementationValidationAllowed,
} from '@/lib/agent/task-verification/task-type-lock'

/** Load file contents for outcome verification — disk first, then index fallback. */
export async function loadVerificationFileContents(
  projectId: string,
  changedFiles: string[]
): Promise<Record<string, string>> {
  const { loadFileContentFromIndex } = await import('@/lib/agent/patch')
  const { readFileFromDisk } = await import('@/lib/agent/patch-persistence')
  const paths = [
    ...new Set([
      ...changedFiles,
      'src/App.tsx',
      'src/index.css',
      'src/App.jsx',
      'src/app.css',
    ]),
  ]
  const fileContents: Record<string, string> = {}
  for (const path of paths) {
    const disk = await readFileFromDisk(projectId, path)
    if (disk != null) {
      fileContents[path] = disk
      continue
    }
    const content = await loadFileContentFromIndex(projectId, path)
    if (content != null) fileContents[path] = content
  }
  return fileContents
}

function domCheckSkipped(c: TaskRequirementCheck): boolean {
  if (c.verifierError) return false
  const d = (c.detail ?? '').toLowerCase()
  return (
    d.includes('inspection unavailable') ||
    d.includes('snapshot not provided') ||
    d.includes('dom check skipped')
  )
}

function hasVerifierErrorChecks(checks: TaskRequirementCheck[]): boolean {
  return checks.some((c) => c.required && c.verifierError && !c.passed)
}

function isCalculatorLayoutDomCheck(id: string): boolean {
  return id.startsWith('preview_calc_') || id === 'preview_layout_changed'
}

function resolveTaskStatus(
  checks: TaskRequirementCheck[],
  ctx?: Pick<TaskVerificationContext, 'technical' | 'previewDom' | 'fileContents'>
): TaskOutcomeStatus {
  const required = checks.filter((c) => c.required)
  if (!required.length) return 'not_applicable'

  const failed = required.filter((c) => !c.passed)

  if (failed.length === 0) return 'requirements_met'

  if (
    failed.some(
      (c) => c.id === 'preview_no_placeholder_ui' && c.passed === false && !domCheckSkipped(c)
    )
  ) {
    return 'failed_verification'
  }

  const verifierFailed = failed.filter((c) => c.verifierError)
  if (verifierFailed.length > 0 && hasVerifierErrorChecks(checks)) {
    const css =
      ctx?.fileContents?.['src/index.css'] ??
      ctx?.fileContents?.['src/app.css'] ??
      ''
    const snapshot = ctx?.previewDom
    if (
      snapshot?.ok &&
      calculatorClassesPresent(snapshot) &&
      ctx?.technical.buildPassed &&
      evaluateCalculatorStaticFallback({ snapshot, cssContent: css }).passed
    ) {
      return 'partial_pass_static_verification'
    }
    return 'verifier_error'
  }

  const calcLayoutFailed = failed.filter(
    (c) => isCalculatorLayoutDomCheck(c.id) && !domCheckSkipped(c) && !c.verifierError
  )
  if (calcLayoutFailed.length > 0) {
    return 'needs_ui_fix'
  }

  const domUnavailable = failed.every((c) => {
    if (!c.id.startsWith('preview_')) return false
    return domCheckSkipped(c)
  })
  if (domUnavailable) return 'partially_met'

  return 'partially_met'
}

export function verifyTaskOutcome(ctx: TaskVerificationContext): TaskVerificationResult {
  const profileId = ctx.profileId
    ? resolveVerifierProfileForObjective(ctx.objective, ctx.profileId)
    : ctx.requirements.length
      ? detectVerifierProfile(ctx.objective)
      : 'generic'

  if (
    (profileId === 'generic' || profileId === 'generic_react_ui' || profileId === 'generic_react_state' || profileId === 'generic_layout') &&
    !ctx.requirements.length
  ) {
    return {
      profileId: profileId === 'generic' ? 'generic_react_ui' : profileId,
      taskStatus: 'not_applicable',
      checks: [],
      missingRequired: [],
      technical: ctx.technical,
    }
  }

  let checks: TaskRequirementCheck[] = []
  const pack = findPackByProfileId(profileId)
  if (pack?.verify) {
    checks = pack.verify(ctx)
  }

  const preview = verifyPreviewDom(ctx)
  if (preview.checks.length) checks = [...checks, ...preview.checks]

  let taskStatus = resolveTaskStatus(checks, ctx)
  if (
    profileId === 'calculator_upgrade' &&
    checks.some((c) => c.id === 'remove_old_two_input_form' && c.required && !c.passed)
  ) {
    taskStatus = 'failed_verification'
  }
  const missingRequired =
    taskStatus === 'verifier_error' || taskStatus === 'partial_pass_static_verification'
      ? []
      : checks.filter((c) => c.required && !c.passed).map((c) => c.label)

  return {
    profileId,
    taskStatus,
    checks,
    missingRequired,
    technical: ctx.technical,
    previewDomSkipped: preview.skipped,
    previewDomNote: preview.note,
  }
}

export function taskStatusToRunStatus(taskStatus: TaskOutcomeStatus): {
  status: 'completed' | 'completed_partial' | 'verification_failed'
  ok: boolean
} {
  switch (taskStatus) {
    case 'requirements_met':
    case 'not_applicable':
    case 'partial_pass_static_verification':
      return { status: 'completed', ok: true }
    case 'needs_ui_fix':
    case 'partially_met':
      return { status: 'completed_partial', ok: false }
    case 'verifier_error':
      return { status: 'completed_partial', ok: false }
    case 'failed_verification':
      return { status: 'verification_failed', ok: false }
  }
}

export const VERIFIER_ERROR_USER_MESSAGE =
  'Build passed, DOM updated, verifier failed to collect layout metrics.'

export function buildVerificationRetryPrompt(
  baseObjective: string,
  result: TaskVerificationResult,
  opts?: { appContent?: string }
): string {
  if (result.taskStatus === 'verifier_error') {
    const verifierDetails = result.checks
      .filter((c) => c.verifierError && !c.passed)
      .map((c) => c.detail)
      .filter(Boolean)
      .slice(0, 4)
    return `${baseObjective.split('\n\nOutcome verification')[0].trim()}

${VERIFIER_ERROR_USER_MESSAGE}
${verifierDetails.length ? `\nDetails:\n${verifierDetails.map((d) => `- ${d}`).join('\n')}` : ''}

Preview inspection could not read computed layout (hidden window or webview). The app may still be correct — re-run preview verification or check the UI manually.`
  }

  if (result.taskStatus === 'partial_pass_static_verification') {
    return `${baseObjective.split('\n\nOutcome verification')[0].trim()}

Build passed and calculator markup/CSS contract verified statically. Computed layout metrics were unavailable — open the preview to confirm visual layout.`
  }

  if (
    result.taskStatus === 'needs_ui_fix' &&
    result.technical.buildPassed
  ) {
    return buildUiFixRepairPrompt(baseObjective, result, {
      appContent: opts?.appContent,
      taskStatus: result.taskStatus,
    })
  }

  const missing = result.checks.filter((c) => c.required && !c.passed)
  const lines = missing.map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ''}`)
  const genericLine =
    'Apply only the minimum changes needed to satisfy the missing requirements; do not keep stale starter UI placeholders.'
  const profileLine = (() => {
    const pack = findPackByProfileId(result.profileId)
    if (pack?.retryHint) return pack.retryHint({ objective: baseObjective })
    return genericLine
  })()
  return `${baseObjective.split('\n\nOutcome verification')[0].trim()}

Outcome verification failed — do NOT keep the old UI. Address every missing requirement before finishing:

${lines.join('\n')}

${profileLine}`
}
