import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { runAgentCommand } from '@/lib/agent/command-runner'
import { bumpPreviewAfterEdits } from '@/lib/agent/preview-loop'
import {
  incrementalReindexFiles,
  touchFileIntel,
} from '@/lib/agent/repo-intelligence/index-cache'
import {
  collectTs7006DiagnosticsForFile,
  tryApplyAllTs7006SurgicalRepair,
} from '@/lib/agent/diagnostics/apply-ts7006-surgical-repair'
import { isTargetedTs7006Repair } from '@/lib/agent/targeted-surgical-edit'
import type { AgentPatch } from '@/types/agent'

export interface DeterministicTs7006EditResult {
  ok: true
  output: string
  patch: AgentPatch
  applied: boolean
  tscPassed: boolean
}

/**
 * Apply all TS7006 parameter types before model find/replace (targeted repair only).
 */
export async function attemptDeterministicTs7006BeforeModel(opts: {
  isTargetedRepair: boolean
  path: string
  projectId: string
  sessionId: string
  before: string
  objective?: string
  tsDiagnosticCode?: string
}): Promise<DeterministicTs7006EditResult | null> {
  const { isTargetedRepair, path, projectId, sessionId, before, objective } = opts
  if (!isTargetedRepair || !isMainAppEntryPath(path)) return null
  if (!isTargetedTs7006Repair(objective, opts.tsDiagnosticCode)) return null

  const diagRefs = collectTs7006DiagnosticsForFile(path, { objective })
  if (!diagRefs.length) return null

  const result = await tryApplyAllTs7006SurgicalRepair({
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
    `Applied deterministic TS7006 repair on ${path}.`,
    `Typed parameters: ${result.edits.map((e) => e.parameterName).join(', ')}.`,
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

  if (result.edits.length > 0 && !result.remainingTs7006?.length) {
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
