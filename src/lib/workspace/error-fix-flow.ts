import type { PendingDiagnosticFix } from '@/store/useWorkspaceStore'
import type { TerminalDiagnostic } from '@/types/workspace'
import { useComposerStore } from '@/store/useComposerStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { buildFixInstruction } from '@/lib/workspace/diagnostics'
import { extractDiagnosticFilePath } from '@/lib/workspace/diagnostic-target'

function enrichDiagnostic(diag: TerminalDiagnostic): TerminalDiagnostic {
  const parsed = extractDiagnosticFilePath(diag.raw || diag.message)
  return {
    ...diag,
    filePath: parsed.filePath ?? diag.filePath,
    line: parsed.line ?? diag.line,
    column: parsed.column ?? diag.column,
  }
}

export function diagnosticToPendingFix(
  projectId: string | null,
  diag: TerminalDiagnostic
): PendingDiagnosticFix {
  const d = enrichDiagnostic(diag)
  return {
    projectId,
    filePath: d.filePath,
    instruction: buildFixInstruction(d),
    line: d.line,
  }
}

/**
 * Prepare error fix: resolve target file, open in editor, set composer target.
 */
export async function prepareErrorFix(
  projectId: string | null,
  fix: PendingDiagnosticFix
): Promise<PendingDiagnosticFix> {
  const parsed = extractDiagnosticFilePath(fix.instruction)
  const targetFile = fix.filePath ?? parsed.filePath
  const line = fix.line ?? parsed.line

  const enriched: PendingDiagnosticFix = {
    ...fix,
    projectId,
    filePath: targetFile,
    line,
    instruction: targetFile
      ? buildFixInstruction({
          id: 'pending',
          ts: Date.now(),
          severity: 'error',
          message: fix.instruction,
          raw: fix.instruction,
          source: 'dev-server',
          filePath: targetFile,
          line,
        })
      : fix.instruction,
  }

  useWorkspaceStore.getState().setPendingDiagnosticFix(enriched)
  useComposerStore.getState().setErrorFixTarget(targetFile ?? null, line)

  if (projectId && targetFile) {
    try {
      await useEditorStore.getState().openFile(projectId, targetFile)
      if (line != null) {
        useEditorStore.getState().revealLineInEditor(line, 1)
      }
    } catch {
      /* file may be missing from index */
    }
  }

  return enriched
}

export async function beginErrorFixFromLatest(
  projectId: string | null
): Promise<PendingDiagnosticFix | null> {
  useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  const latest = useWorkspaceStore.getState().fixLatestError()
  if (!latest) return null
  return prepareErrorFix(projectId, latest)
}

export async function beginErrorFixFromDiagnostic(
  projectId: string | null,
  diag: TerminalDiagnostic
): Promise<PendingDiagnosticFix> {
  useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  const fix = diagnosticToPendingFix(projectId, diag)
  useWorkspaceStore.getState().setPendingDiagnosticFix(fix)
  return prepareErrorFix(projectId, fix)
}
