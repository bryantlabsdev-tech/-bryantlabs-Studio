import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { runAgentCommand } from '@/lib/agent/command-runner'
import { bumpPreviewAfterEdits } from '@/lib/agent/preview-loop'
import {
  incrementalReindexFiles,
  touchFileIntel,
} from '@/lib/agent/repo-intelligence/index-cache'
import {
  collectTs2322DiagnosticsForFile,
  tryApplyAllTs2322SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts2322-surgical-repair'
import { isTargetedTs2322Repair } from '@/lib/agent/targeted-surgical-edit'
import type { AgentPatch } from '@/types/agent'

export interface DeterministicTs2322EditResult {
  ok: true
  output: string
  patch: AgentPatch
  applied: boolean
  tscPassed: boolean
}

/**
 * Apply deterministic TS2322 type fixes before model find/replace (targeted repair only).
 */
export async function attemptDeterministicTs2322BeforeModel(opts: {
  isTargetedRepair: boolean
  path: string
  projectId: string
  sessionId: string
  before: string
  objective?: string
  tsDiagnosticCode?: string
}): Promise<DeterministicTs2322EditResult | null> {
  const { isTargetedRepair, path, projectId, sessionId, before, objective } = opts
  if (!isTargetedRepair || !isMainAppEntryPath(path)) return null
  if (!isTargetedTs2322Repair(objective, opts.tsDiagnosticCode)) return null

  const diagRefs = collectTs2322DiagnosticsForFile(path, { objective, fileContent: before })
  if (!diagRefs.length) return null

  const result = await tryApplyAllTs2322SurgicalRepair({
    projectId,
    sessionId,
    path,
    before,
    objective,
    runTsc: async (pid) =>
      runAgentCommand(pid, 'npx tsc --noEmit', { confirmed: true }),
  })

  if (!result.ok) return null

  bumpPreviewAfterEdits(projectId)
  void touchFileIntel(projectId, path, 'edit')
  void incrementalReindexFiles(projectId, [path])

  const tscPassed = result.tscPassed !== false
  const lines = [
    `Applied deterministic TS2322 repair on ${path}.`,
    `Patches: ${result.edits.map((e) => e.summary).join('; ')}.`,
  ]
  if (result.tscPassed === false && result.tscOutput) {
    lines.push('', 'TypeScript check still reports errors:', result.tscOutput.slice(-1500))
  } else if (tscPassed) {
    lines.push('', 'npx tsc --noEmit passed — continue with npm run build.')
  }

  if (tscPassed) {
    return {
      ok: true,
      output: lines.join('\n'),
      patch: result.patch,
      applied: true,
      tscPassed: true,
    }
  }

  if (result.edits.length > 0 && !result.remainingTs2322?.length) {
    return {
      ok: true,
      output: lines.join('\n'),
      patch: result.patch,
      applied: true,
      tscPassed: false,
    }
  }

  return null
}
