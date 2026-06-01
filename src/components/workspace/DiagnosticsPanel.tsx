import { AlertCircle, Wrench } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { buildFixInstruction } from '@/lib/workspace/diagnostics'
import { beginErrorFixFromDiagnostic, beginErrorFixFromLatest } from '@/lib/workspace/error-fix-flow'
import type { TerminalDiagnostic } from '@/types/workspace'

interface DiagnosticsPanelProps {
  projectId: string | null
}

export function DiagnosticsPanel({ projectId }: DiagnosticsPanelProps) {
  const diagnostics = useWorkspaceStore((s) => s.diagnostics)
  const syncDiagnostics = useWorkspaceStore((s) => s.syncDiagnosticsFromLogs)
  const recordAction = useWorkspaceStore((s) => s.recordAction)
  if (!diagnostics.length) {
    return (
      <div className="p-4 text-sm text-bl-muted space-y-2">
        <p>No errors detected in dev server logs.</p>
        <button
          type="button"
          onClick={() => syncDiagnostics()}
          className="text-xs text-bl-accent hover:underline"
        >
          Refresh from logs
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 px-3 py-2 border-b border-bl-border/50 flex items-center justify-between">
        <span className="text-[11px] font-medium text-bl-muted uppercase tracking-wide">
          {diagnostics.length} issue{diagnostics.length !== 1 ? 's' : ''}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              void beginErrorFixFromLatest(projectId).then((fix) => {
                if (fix) useDesktopStore.getState().setAgentPanelOpen(true)
              })
            }}
            className="text-[10px] text-bl-accent hover:underline"
          >
            Fix latest
          </button>
          <button
            type="button"
            onClick={() => syncDiagnostics()}
            className="text-[10px] text-bl-muted hover:underline"
          >
            Refresh
          </button>
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto p-2 space-y-2">
        {diagnostics.map((d) => (
          <DiagnosticRow
            key={d.id}
            diag={d}
            projectId={projectId}
            onFix={() => {
              recordAction({
                type: 'terminal-fix',
                status: 'pending',
                filePath: d.filePath,
                summary: `Fix: ${d.message.slice(0, 60)}`,
                prompt: buildFixInstruction(d),
              })
            }}
          />
        ))}
      </ul>
    </div>
  )
}

function DiagnosticRow({
  diag,
  projectId,
  onFix,
}: {
  diag: TerminalDiagnostic
  projectId: string | null
  onFix: () => void
}) {
  const openFile = useEditorStore((s) => s.openFile)
  async function handleFix() {
    onFix()
    await beginErrorFixFromDiagnostic(projectId, diag)
    useDesktopStore.getState().setAgentPanelOpen(true)
  }

  return (
    <li
      className={cn(
        'rounded-lg border p-2.5 text-[11px] space-y-1.5',
        diag.severity === 'error'
          ? 'border-red-500/30 bg-red-500/5'
          : 'border-amber-500/30 bg-amber-500/5'
      )}
    >
      <div className="flex items-start gap-1.5">
        <AlertCircle
          className={cn(
            'h-3.5 w-3.5 shrink-0 mt-0.5',
            diag.severity === 'error' ? 'text-red-400' : 'text-amber-400'
          )}
        />
        <p className="text-bl-text break-words flex-1 leading-snug">{diag.message}</p>
      </div>
      {diag.filePath && (
        <p className="font-mono text-[10px] text-bl-muted pl-5">
          {diag.filePath}
          {diag.line != null ? `:${diag.line}` : ''}
        </p>
      )}
      <div className="flex gap-1.5 pl-5">
        {diag.filePath && projectId && (
          <button
            type="button"
            onClick={() => void openFile(projectId, diag.filePath!)}
            className="px-2 py-0.5 rounded text-[10px] bg-bl-surface-2 hover:bg-bl-surface text-bl-text"
          >
            Open file
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleFix()}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-bl-accent/20 text-bl-accent hover:bg-bl-accent/30"
          title="Open file and use inline AI fix (select code, then ⌘K)"
        >
          <Wrench className="h-3 w-3" />
          Fix with AI
        </button>
      </div>
    </li>
  )
}
