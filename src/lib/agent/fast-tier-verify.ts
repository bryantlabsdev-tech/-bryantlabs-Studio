import type { RunTechnicalStatus } from '@/lib/agent/task-verification/types'
import type { StructuredDiagnostic } from '@/types/agent-run'
import {
  hasBlockingErrors,
  parseStructuredDiagnostics,
} from '@/lib/workspace/structured-diagnostics'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'

/**
 * Fast tier skips npm/tsc verify commands — still derive honest technical status
 * from dev-server logs instead of assuming buildPassed: true.
 */
export function buildFastTierTechnicalStatus(opts: {
  changedFilesCount: number
  previewOk: boolean
}): { technical: RunTechnicalStatus; diagnostics: StructuredDiagnostic[] } {
  useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  const devLogs = useDesktopStore.getState().devServerLogs
  const diagnostics = parseStructuredDiagnostics(devLogs, 'dev-server')
  const blocking = hasBlockingErrors(diagnostics)

  return {
    diagnostics,
    technical: {
      patchesApplied: opts.changedFilesCount > 0,
      buildPassed: !blocking,
      previewRunning: opts.previewOk,
      diagnosticsClear: !blocking,
    },
  }
}
