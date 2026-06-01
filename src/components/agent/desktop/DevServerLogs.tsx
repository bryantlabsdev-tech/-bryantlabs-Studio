import { useEffect, useRef, useMemo } from 'react'
import { Wrench } from 'lucide-react'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { parseDiagnosticsFromLogs } from '@/lib/workspace/diagnostics'
import {
  beginErrorFixFromDiagnostic,
  beginErrorFixFromLatest,
} from '@/lib/workspace/error-fix-flow'
import type { TerminalDiagnostic } from '@/types/workspace'

const ERROR_LINE =
  /(?:error TS\d+|\[ERROR\]|✘|Failed to compile|Module not found|Cannot find module|ENOENT|SyntaxError|TypeError|ReferenceError)/i

interface DevServerLogsProps {
  projectId?: string | null
}

export function DevServerLogs({ projectId }: DevServerLogsProps) {
  const logs = useDesktopStore((s) => s.devServerLogs)
  const filteredLogs = useMemo(
    () =>
      projectId
        ? logs.filter((e) => !e.projectId || e.projectId === projectId)
        : logs,
    [logs, projectId]
  )
  const recordAction = useWorkspaceStore((s) => s.recordAction)
  const setRightPanelTab = useDesktopStore((s) => s.setRightPanelTab)
  const bottomRef = useRef<HTMLDivElement>(null)

  const diagByRaw = useMemo(() => {
    const parsed = parseDiagnosticsFromLogs(filteredLogs, 'dev-server')
    const map = new Map<string, TerminalDiagnostic>()
    for (const d of parsed) {
      map.set(d.raw, d)
    }
    return map
  }, [filteredLogs])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [filteredLogs.length])

  async function fixFromDiag(diag: TerminalDiagnostic) {
    const fix = await beginErrorFixFromDiagnostic(projectId ?? null, diag)
    recordAction({
      type: 'terminal-fix',
      status: 'pending',
      filePath: fix.filePath,
      summary: `Fix: ${diag.message.slice(0, 60)}`,
      prompt: fix.instruction,
    })
    useDesktopStore.getState().setAgentPanelOpen(true)
    setRightPanelTab('diagnostics')
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="shrink-0 flex items-center justify-end gap-1.5 px-1.5 py-0.5 border-b border-bl-border/20">
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const fix = await beginErrorFixFromLatest(projectId ?? null)
              if (!fix) return
              recordAction({
                type: 'terminal-fix',
                status: 'pending',
                filePath: fix.filePath,
                summary: 'Fix latest error',
                prompt: fix.instruction,
              })
              useDesktopStore.getState().setAgentPanelOpen(true)
            })()
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-bl-accent/20 text-bl-accent hover:bg-bl-accent/30"
        >
          <Wrench className="h-3 w-3" />
          Fix latest error
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-1.5 py-1 font-mono text-[10px] leading-[1.35]">
      {filteredLogs.length === 0 ? (
        <p className="text-bl-muted">Child app dev server output will appear here after you start the server.</p>
      ) : (
        filteredLogs.map((entry, i) => {
          const diag = diagByRaw.get(entry.line.trim())
          const isError = ERROR_LINE.test(entry.line) || !!diag
          return (
            <div
              key={`${entry.ts}-${i}`}
              className={`group flex gap-1 text-bl-text/90 whitespace-pre-wrap break-all ${isError ? 'text-red-300/90' : ''}`}
            >
              <span className="text-bl-muted select-none shrink-0">
                {new Date(entry.ts).toLocaleTimeString()}{' '}
              </span>
              <span className="flex-1 min-w-0">{entry.line}</span>
              {diag && (
                <button
                  type="button"
                  onClick={() => void fixFromDiag(diag)}
                  className="shrink-0 opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-bl-accent/20 text-bl-accent hover:bg-bl-accent/30"
                  title="Open file and fix with AI"
                >
                  <Wrench className="h-3 w-3" />
                  Fix
                </button>
              )}
            </div>
          )
        })
      )}
      <div ref={bottomRef} />
      </div>
    </div>
  )
}
