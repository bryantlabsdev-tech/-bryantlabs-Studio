import type { AgentToolName } from '@/types/tool-loop'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { pathExistsInFileMap, type ProjectFileMap } from '@/lib/agent/project-file-map'
import { normalizeToolArgs } from '@/lib/agent/tool-loop/tool-names'
import {
  editFileValidationRetryMessage,
  repairEditFileArgs,
  validateEditFileForm,
} from '@/lib/agent/tool-loop/edit-file-args'
import {
  emitEditPolicyDiagnostics,
  enforceAuthoritativeFileEditPolicy,
  resolveFileEditPolicy,
} from '@/lib/agent/edit-policy-resolver'
import { summarizeEditFileArgsForPolicy } from '@/lib/agent/tool-loop/edit-file-args'
import {
  isPathAllowedByConstraints,
  type EditConstraintPolicy,
} from '@/lib/agent/edit-constraints'

export interface ToolLoopContext {
  allowedEditFiles: string[]
  constraintPolicy?: EditConstraintPolicy
  fileMap?: ProjectFileMap
  /** Paths scheduled for creation in the plan (newFile: true). */
  scheduledCreations?: Set<string>
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  /** Task objective — broad UI rebuild policy resolution. */
  objective?: string
  /** Build-error repair — surgical find+replace only. */
  isTargetedRepair?: boolean
  /** Live run / stream sink for edit-policy diagnostics. */
  onPolicyDiagnostic?: (message: string) => void
}

export function strToolArg(
  args: Record<string, unknown> | undefined,
  key: string
): string {
  const v = args?.[key]
  return typeof v === 'string' ? v.trim() : ''
}

function pathHint(ctx: ToolLoopContext): string {
  if (!ctx.allowedEditFiles.length) return ''
  return ` Use one of: ${ctx.allowedEditFiles.join(', ')}.`
}

export type ToolValidationResult =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; message: string }

/**
 * Validate and normalize tool args before execution.
 * Invalid tools are not run — message is fed back to the model for retry.
 */
export function validateToolArgs(
  tool: AgentToolName,
  args: Record<string, unknown> | undefined,
  ctx: ToolLoopContext
): ToolValidationResult {
  const normalized = normalizeToolArgs(tool, args ?? {}) ?? {}

  if (tool === 'read_file') {
    const path = strToolArg(normalized, 'path')
    if (!path) {
      return {
        ok: false,
        message:
          `Tool read_file requires args.path (string). Example: { "tool": "read_file", "args": { "path": "src/App.tsx" } }.` +
          pathHint(ctx),
      }
    }
    const norm = normalizeRepoPath(path)
    if (ctx.fileMap && norm) {
      const scheduled = ctx.scheduledCreations?.has(norm)
      if (!pathExistsInFileMap(ctx.fileMap, norm) && !scheduled) {
        const sample = [...ctx.fileMap.existingPaths].sort().slice(0, 8).join(', ')
        return {
          ok: false,
          message: `read_file blocked: "${path}" does not exist on disk. Do not inspect missing files — edit an existing path (${sample}) or create_file first if scheduled with newFile.`,
        }
      }
    }
    return { ok: true, args: { ...normalized, path } }
  }

  if (tool === 'list_dir') {
    const path = strToolArg(normalized, 'path').replace(/^\//, '')
    return { ok: true, args: { ...normalized, path } }
  }

  if (tool === 'grep' || tool === 'codebase_search') {
    const query = strToolArg(normalized, 'query')
    if (!query) {
      return {
        ok: false,
        message:
          `Tool ${tool} requires args.query (string). Example: { "tool": "${tool}", "args": { "query": "auth handler" } }.`,
      }
    }
    return { ok: true, args: { ...normalized, query } }
  }

  if (tool === 'run_tests') {
    return { ok: true, args: normalized }
  }

  if (tool === 'git_status') {
    return { ok: true, args: normalized }
  }

  if (tool === 'git_diff') {
    return { ok: true, args: normalized }
  }

  if (tool === 'run_terminal') {
    const command = strToolArg(normalized, 'command')
    if (!command) {
      return {
        ok: false,
        message:
          'Tool run_terminal requires args.command (string). Example: { "tool": "run_terminal", "args": { "command": "npm run build" } }.',
      }
    }
    return { ok: true, args: { ...normalized, command } }
  }

  if (tool === 'read_diagnostics') {
    return { ok: true, args: normalized }
  }

  if (tool === 'edit_file') {
    const { args: repaired, repairs } = repairEditFileArgs(normalized)
    const path = strToolArg(repaired, 'path')
    if (!path) {
      return {
        ok: false,
        message: editFileValidationRetryMessage(
          `Tool edit_file requires args.path (string).` + pathHint(ctx),
          repairs
        ),
      }
    }
    if (ctx.allowedEditFiles.length && !ctx.allowedEditFiles.includes(path)) {
      return {
        ok: false,
        message: `edit_file blocked: "${path}" is outside scoped files. Only edit: ${ctx.allowedEditFiles.join(', ')}.`,
      }
    }
    if (ctx.constraintPolicy) {
      const check = isPathAllowedByConstraints(path, ctx.constraintPolicy)
      if (!check.ok) {
        return {
          ok: false,
          message: `edit_file blocked: ${check.reason ?? 'user constraint'}`,
        }
      }
    }
    const tsDiagnosticCode = ctx.objective?.match(/\b(TS\d{4})\b/i)?.[1]
    const fileEditPolicy = enforceAuthoritativeFileEditPolicy(
      resolveFileEditPolicy({
        path,
        runCreatedFiles: ctx.runCreatedFiles,
        runCreatedFilePaths: ctx.runCreatedFilePaths,
        objective: ctx.objective,
        isTargetedRepair: ctx.isTargetedRepair,
        tsDiagnosticCode,
      }),
      {
        path,
        runCreatedFiles: ctx.runCreatedFiles,
        runCreatedFilePaths: ctx.runCreatedFilePaths,
        objective: ctx.objective,
        isTargetedRepair: ctx.isTargetedRepair,
        tsDiagnosticCode,
      }
    )
    emitEditPolicyDiagnostics(
      'validator',
      fileEditPolicy,
      ctx.onPolicyDiagnostic,
      `toolInput ${summarizeEditFileArgsForPolicy(repaired)}`,
      { isTargetedRepair: ctx.isTargetedRepair, objective: ctx.objective }
    )
    const formCheck = validateEditFileForm(repaired, {
      path,
      fileEditPolicy,
      isTargetedRepair: ctx.isTargetedRepair,
      objective: ctx.objective,
    })
    if (!formCheck.ok) {
      return {
        ok: false,
        message: editFileValidationRetryMessage(
          formCheck.message,
          repairs,
          fileEditPolicy,
          path,
          ctx.onPolicyDiagnostic,
          { isTargetedRepair: ctx.isTargetedRepair, objective: ctx.objective }
        ),
      }
    }
    return { ok: true, args: formCheck.args }
  }

  if (tool === 'done') {
    const summary = strToolArg(normalized, 'summary')
    if (!summary) {
      return {
        ok: false,
        message:
          'Tool done requires args.summary (string). Example: { "tool": "done", "args": { "summary": "Calculator UI updated" }, "done": true }.',
      }
    }
    return { ok: true, args: { ...normalized, summary } }
  }

  return { ok: true, args: normalized }
}

export function toolValidationRetryMessage(message: string): string {
  return `${message} Return corrected JSON with the required args — do not call the tool with empty args.`
}
