import type { AgentRunCompletionSummary, StreamEntry } from '@/types/agent-run'
import type { AgentToolName, ComposerToolStep, ToolStepStatus } from '@/types/tool-loop'
import { generateId } from '@/lib/utils'
import { useComposerStore } from '@/store/useComposerStore'
import { humanToolLabel } from '@/lib/agent/composer-stream'

/** Normalize legacy status values */
export function normalizeStepStatus(
  status: ToolStepStatus | 'done' | 'error'
): ToolStepStatus {
  if (status === 'done') return 'success'
  if (status === 'error') return 'failed'
  return status
}

export function emitLiveStep(step: ComposerToolStep): void {
  useComposerStore.getState().pushToolStep({
    ...step,
    status: normalizeStepStatus(step.status as ToolStepStatus | 'done' | 'error'),
  })
}

export function patchLiveStep(
  id: string,
  patch: Partial<ComposerToolStep>
): void {
  useComposerStore.getState().updateToolStep(id, patch)
}

export function appendLiveOutput(id: string, chunk: string): void {
  useComposerStore.getState().appendToolStepLiveOutput(id, chunk)
}

/** Compact decision line in the unified stream */
export function emitDecision(text: string, opts?: { nextHint?: string }): void {
  const t = text.trim()
  if (!t) return
  emitLiveStep({
    id: generateId(),
    ts: Date.now(),
    tool: 'read_diagnostics',
    summary: t,
    status: 'success',
    stepKind: 'decision',
    isStatus: true,
    nextHint: opts?.nextHint,
  })
}

export function emitHeartbeat(label: string): void {
  const store = useComposerStore.getState()
  store.setStreamHeartbeat(label)
}

export function clearHeartbeat(): void {
  useComposerStore.getState().setStreamHeartbeat(null)
}

export function routeStreamEntryToLiveUI(entry: StreamEntry): void {
  const msg = entry.message.trim()
  if (!msg) return

  switch (entry.type) {
    case 'thought':
      emitDecision(msg)
      break
    case 'retry':
      if (!/could not parse agent step/i.test(msg)) {
        emitDecision(msg, { nextHint: 'Retrying…' })
      }
      break
    case 'terminal':
      emitLiveStep({
        id: generateId(),
        ts: Date.now(),
        tool: 'run_terminal',
        summary: msg.startsWith('$') ? msg : `Terminal: ${msg.slice(0, 80)}`,
        status: 'running',
        body: msg,
        stepKind: 'status',
        isStatus: true,
      })
      break
    case 'edit':
      emitDecision(msg, { nextHint: 'Continuing edits…' })
      break
    case 'status':
    case 'action':
      if (/preview/i.test(msg)) {
        emitLiveStep({
          id: generateId(),
          ts: Date.now(),
          tool: 'done',
          summary: 'Preview refreshed',
          status: 'success',
          stepKind: 'status',
          isStatus: true,
          nextHint: 'Check the preview panel',
        })
      } else {
        emitDecision(msg)
      }
      break
    default:
      break
  }
}

export function createPendingToolStep(
  tool: AgentToolName,
  args?: Record<string, unknown>,
  why?: string
): ComposerToolStep {
  return {
    id: generateId(),
    ts: Date.now(),
    tool,
    summary: humanToolLabel(tool, args, 'running'),
    status: 'pending',
    filePath:
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.file === 'string'
          ? args.file
          : undefined,
    command: typeof args?.command === 'string' ? args.command : undefined,
    why,
    stepKind: 'tool',
  }
}

/** Push a final, Cursor-style run completion summary card into the live stream. */
export function emitRunCompletionSummaryCard(completion: AgentRunCompletionSummary): void {
  const status =
    completion.status === 'failed' ||
    completion.status === 'verification_failed' ||
    completion.status === 'cancelled'
      ? 'failed'
      : 'success'

  useComposerStore.getState().pushToolStep({
    id: generateId(),
    ts: Date.now(),
    tool: 'done',
    summary: 'Run summary',
    status,
    isStatus: true,
    stepKind: 'completion_summary',
    body: completion.rawText,
    completion,
  })
}
