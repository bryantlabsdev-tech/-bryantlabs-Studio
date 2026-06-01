import type { AgentToolName } from '@/types/tool-loop'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import type { ToolLoopProgressionTracker } from '@/lib/agent/tool-loop/tool-loop-progression'
import { buildStrictEditFilePrompt } from '@/lib/agent/tool-loop/progression-edit-fallback'

export type ProgressionRouteAction =
  | 'allow'
  | 'coerce'
  | 'reject'
  | 'force_edit_turn'

export interface ProgressionRouteResult {
  action: ProgressionRouteAction
  /** Target path for edit enforcement */
  path?: string
  /** Updated tool call when action is coerce */
  tool?: AgentToolName
  args?: Record<string, unknown>
  message?: string
  stalled?: boolean
  /** Strict model prompt including already-read file body */
  forcedEditPrompt?: string
}

function readPathFromArgs(args: Record<string, unknown> | undefined): string | null {
  const raw =
    typeof args?.path === 'string'
      ? args.path
      : typeof args?.file === 'string'
        ? args.file
        : undefined
  if (!raw) return null
  return normalizeRepoPath(raw) || null
}

/**
 * Enforce READ → EDIT progression: block duplicate read_file and coerce to edit_file.
 */
export function applyProgressionRoute(
  tool: AgentToolName,
  args: Record<string, unknown> | undefined,
  progression: ToolLoopProgressionTracker
): ProgressionRouteResult {
  const check = progression.checkBeforeTool(tool, args)
  if (check.ok) {
    return { action: 'allow' }
  }

  const path = readPathFromArgs(args)

  if (tool === 'read_file' && path) {
    progression.setEnforcedEditPath(path)
    const blockCount = progression.recordBlockedReadAttempt(path)

    if (blockCount >= 2) {
      const content = progression.getLastReadContent(path) ?? ''
      return {
        action: 'force_edit_turn',
        path,
        message:
          `read_file blocked again on "${path}" — forcing edit_file turn. ` +
          'Do not read this file again until you edit it.',
        forcedEditPrompt: buildStrictEditFilePrompt(path, content),
      }
    }

    const content = progression.getLastReadContent(path) ?? ''
    return {
      action: 'coerce',
      tool: 'edit_file',
      path,
      args: {
        path,
        summary: `Progression router: edit required after read_file on ${path}`,
        progressionCoerced: true,
      },
      message:
        check.message +
        `\n\nYou must call edit_file for "${path}". Do not call read_file. ` +
        `Return only a valid edit_file payload.\n\n` +
        (content ? buildStrictEditFilePrompt(path, content) : ''),
    }
  }

  return {
    action: 'reject',
    message: check.message,
    stalled: check.stalled,
  }
}
