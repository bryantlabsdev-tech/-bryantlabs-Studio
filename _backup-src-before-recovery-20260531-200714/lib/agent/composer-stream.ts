import type { AgentRunStatus } from '@/types/agent-run'
import type {
  AgentActivityPhase,
  AgentToolName,
  ComposerToolStep,
  ToolStepStatus,
} from '@/types/tool-loop'
import { generateId } from '@/lib/utils'
import { useComposerStore } from '@/store/useComposerStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { emitLiveStep, normalizeStepStatus } from '@/lib/agent/agent-live-stream'
import { FULL_REGEN_ESCALATION_MESSAGE } from '@/lib/agent/jsx-full-regeneration'
import type { EditRetryMode } from '@/lib/agent/jsx-edit-strategy'
import {
  getRetryStrategyLabel,
  isFullRegenerationStrategy,
} from '@/lib/agent/jsx-edit-strategy'
import { PARSE_FAILURE_STEP_ID } from '@/lib/agent/tool-loop/tool-loop-parse'

const FULL_REWRITE_STEP_ID = 'jsx-full-rewrite-step'

export function runStatusToActivity(status: AgentRunStatus): AgentActivityPhase {
  switch (status) {
    case 'planning':
    case 'reading_files':
    case 'retrying':
    case 'fixing_errors':
      return 'thinking'
    case 'editing':
    case 'applying':
      return 'editing'
    case 'installing':
    case 'running':
    case 'starting_server':
      return 'running'
    case 'verifying':
      return 'verifying'
    case 'preview_ready':
      return 'preview_ready'
    case 'completed':
    case 'completed_partial':
    case 'verification_failed':
      return 'idle'
    default:
      return 'thinking'
  }
}

export function activityPhaseLabel(phase: AgentActivityPhase): string {
  switch (phase) {
    case 'thinking':
      return 'Thinking…'
    case 'editing':
      return 'Editing…'
    case 'running':
      return 'Running commands…'
    case 'verifying':
      return 'Verifying…'
    case 'preview_ready':
      return 'Preview ready'
    default:
      return ''
  }
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path
}

/** Cursor-style live labels for tool cards */
export function humanToolLabel(
  tool: AgentToolName,
  args?: Record<string, unknown>,
  status?: ToolStepStatus | 'running'
): string {
  const path =
    typeof args?.path === 'string'
      ? args.path
      : typeof args?.file === 'string'
        ? args.file
        : ''
  const cmd = typeof args?.command === 'string' ? args.command : ''
  const query =
    typeof args?.query === 'string'
      ? args.query
      : typeof args?.pattern === 'string'
        ? args.pattern
        : ''

  const suffix =
    status === 'running' || status === 'pending' || status === 'retrying' ? '…' : ''

  switch (tool) {
    case 'read_file':
      return path ? `Reading ${fileName(path)}${suffix}` : `Reading file${suffix}`
    case 'list_dir':
      return path ? `Listing ${path}${suffix}` : `Listing directory${suffix}`
    case 'grep':
      return query ? `Searching "${query}"${suffix}` : `Searching codebase${suffix}`
    case 'edit_file':
      return path ? `Editing ${fileName(path)}${suffix}` : `Editing file${suffix}`
    case 'run_terminal':
      return cmd ? `Running ${cmd}${suffix}` : `Running command${suffix}`
    case 'read_diagnostics':
      return status === 'running' || status === 'pending'
        ? 'Checking diagnostics…'
        : 'Checked diagnostics'
    case 'done':
      return 'Finished'
    default:
      return `${tool}${suffix}`
  }
}

export function buildToolStep(opts: {
  tool: AgentToolName
  args?: Record<string, unknown>
  status: ToolStepStatus | 'done' | 'error' | 'running'
  body?: string
  patchSummary?: string
  patch?: { path: string; summary?: string }
  isStatus?: boolean
  id?: string
  editPreview?: ComposerToolStep['editPreview']
  nextHint?: string
  why?: string
  liveOutput?: string[]
}): ComposerToolStep {
  const path =
    opts.patch?.path ??
    (typeof opts.args?.path === 'string' ? opts.args.path : undefined) ??
    (typeof opts.args?.file === 'string' ? opts.args.file : undefined)
  const command = typeof opts.args?.command === 'string' ? opts.args.command : undefined
  const status = normalizeStepStatus(opts.status)

  return {
    id: opts.id ?? generateId(),
    ts: Date.now(),
    tool: opts.tool,
    summary: humanToolLabel(opts.tool, opts.args, status === 'success' ? undefined : status),
    status,
    filePath: path,
    command,
    patchSummary: opts.patchSummary ?? opts.patch?.summary,
    body: opts.body,
    liveOutput: opts.liveOutput,
    editPreview: opts.editPreview,
    nextHint: opts.nextHint,
    why: opts.why,
    isStatus: opts.isStatus,
    stepKind: opts.isStatus ? 'status' : 'tool',
  }
}

/** Push or update a tool step (same id = update in place). */
export function emitToolStep(step: ComposerToolStep): void {
  emitLiveStep(step)
}

export function emitStatusStep(
  label: string,
  opts?: {
    body?: string
    why?: string
    tool?: AgentToolName
    status?: ToolStepStatus | 'running' | 'done'
    nextHint?: string
  }
): void {
  const status =
    opts?.status === 'done'
      ? 'success'
      : opts?.status === 'running'
        ? 'running'
        : (opts?.status ?? 'success')
  emitToolStep({
    id: generateId(),
    ts: Date.now(),
    tool: opts?.tool ?? 'read_diagnostics',
    summary: label,
    status,
    body: opts?.body,
    why: opts?.why,
    nextHint: opts?.nextHint,
    isStatus: true,
    stepKind: 'status',
  })
}

/** High-signal rollback card after failed post-apply verification. */
export function emitRollbackStep(opts: {
  reason: string
  restoredFiles: number
  summary?: string
}): void {
  const { reason, restoredFiles, summary } = opts
  const body = [
    `Verification failed: ${reason}`,
    `Rollback applied to ${restoredFiles} file(s).`,
    summary ? `Details: ${summary}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  emitToolStep({
    id: generateId(),
    ts: Date.now(),
    tool: 'edit_file',
    summary: 'Verification failed — rollback applied',
    status: 'failed',
    body,
    isStatus: true,
    stepKind: 'rollback',
    nextHint: 'Review diagnostics or retry with narrower scope',
  })
}

/** Single in-place card for tool JSON parse failures (avoids spam). */
export function emitParseFailureStep(opts: {
  rawPreview: string
  consecutive: number
  total: number
  maxTotal: number
  modelWarning?: string | null
  stopped?: boolean
}): void {
  const bodyLines = [
    'Model response could not be parsed as tool JSON.',
    '',
    `Retries: ${opts.total}/${opts.maxTotal} (${opts.consecutive} consecutive)`,
    opts.modelWarning ? `\n⚠ ${opts.modelWarning}` : '',
    '',
    'Raw preview:',
    opts.rawPreview.slice(0, 1200),
  ].filter(Boolean)

  emitLiveStep({
    id: PARSE_FAILURE_STEP_ID,
    ts: Date.now(),
    tool: 'read_diagnostics',
    summary: opts.stopped
      ? 'Model response could not be parsed — run stopped'
      : `Model response could not be parsed (${opts.total}/${opts.maxTotal})`,
    status: opts.stopped ? 'failed' : 'retrying',
    body: bodyLines.join('\n'),
    stepKind: 'parse_error',
    parseAttempt: opts.total,
    isStatus: true,
    nextHint: opts.stopped ? 'Change model or retry the task' : 'Waiting for valid JSON…',
  })
}

const TEMPLATE_FALLBACK_STEP_ID = 'template-fallback-step'

/** Shown when applying a hardcoded template after model full rewrite failed. */
export function emitTemplateFallbackStep(message: string): void {
  emitLiveStep({
    id: TEMPLATE_FALLBACK_STEP_ID,
    ts: Date.now(),
    tool: 'edit_file',
    summary: 'Using built-in template',
    status: 'running',
    body: message,
    stepKind: 'full_rewrite',
    isStatus: true,
    nextHint: 'Validating and applying safe template…',
  })
}

/** Shown once when escaping surgical JSX loops via full regeneration. */
export function emitFullRewriteStep(path: string, broadRebuildMessage?: string): void {
  const body = broadRebuildMessage
    ? `${FULL_REGEN_ESCALATION_MESSAGE}\n\n${broadRebuildMessage}`
    : FULL_REGEN_ESCALATION_MESSAGE
  emitLiveStep({
    id: FULL_REWRITE_STEP_ID,
    ts: Date.now(),
    tool: 'edit_file',
    summary: 'Switching to full component regeneration',
    status: 'running',
    filePath: path,
    body,
    stepKind: 'full_rewrite',
    editStrategy: 'full_regeneration',
    isStatus: true,
    nextHint: 'Running full component regeneration…',
  })
}

/** Pre-apply validation failure — Cursor-style retry card */
export function emitValidationFailedStep(opts: {
  path: string
  issues: string[]
  retryCount: number
  maxRetries: number
  retrying: boolean
  strategy?: EditRetryMode
}): void {
  const { path, issues, retryCount, maxRetries, retrying, strategy } = opts
  const strategyHint = strategy ? getRetryStrategyLabel(strategy) : undefined
  const body = [
    'Validation failed:',
    ...issues.map((i) => `- ${i}`),
    '',
    retrying ? 'Retrying fix…' : 'Needs your help — automatic retries exhausted.',
  ].join('\n')
  emitToolStep({
    id: generateId(),
    ts: Date.now(),
    tool: 'read_diagnostics',
    summary: retrying
      ? `Validation failed — retrying fix (${retryCount}/${maxRetries})…`
      : `Validation failed — needs your help`,
    status: retrying ? 'retrying' : 'failed',
    filePath: path,
    body,
    isStatus: true,
    stepKind: 'validation',
    editStrategy: strategy,
    nextHint: retrying
      ? strategyHint ??
        (strategy && isFullRegenerationStrategy(strategy)
          ? 'Running full component regeneration…'
          : 'Applying surgical fix…')
      : 'Review the file or send a follow-up',
  })
}

export function syncActivityFromRunStatus(status: AgentRunStatus): void {
  const phase = runStatusToActivity(status)
  useComposerStore.getState().setAgentActivityPhase(phase)
}

export async function openEditedFileInEditor(projectId: string, path: string): Promise<void> {
  if (!path) return
  try {
    await useEditorStore.getState().openFile(projectId, path)
    useDesktopStore.getState().setCenterTab('editor')
    useComposerStore.getState().upsertFileActivity({
      path,
      fileName: fileName(path),
      reason: 'Edited by agent',
      status: 'modified',
    })
  } catch {
    /* ignore */
  }
}

export function focusDiagnosticsPanel(): void {
  useDesktopStore.getState().setBottomPanelOpen(true)
  useDesktopStore.getState().setRightPanelTab('diagnostics')
}
