import { useEffect, useState } from 'react'
import { ChevronRight, Loader2, RefreshCw, Box } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useSymbolStore } from '@/store/useSymbolStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { getSymbolsForFile } from '@/lib/semantic/symbolGraph'
import type { SymbolEntry, SymbolKind } from '@/types/symbol-graph'

const KIND_COLORS: Partial<Record<SymbolKind, string>> = {
  function: 'text-violet-400',
  component: 'text-cyan-400',
  hook: 'text-amber-400',
  interface: 'text-blue-400',
  type: 'text-blue-300',
  variable: 'text-bl-text',
  const: 'text-green-400',
}

interface SymbolsPanelProps {
  projectId: string | null
}

export function SymbolsPanel({ projectId }: SymbolsPanelProps) {
  const graph = useSymbolStore((s) => s.graph)
  const building = useSymbolStore((s) => s.building)
  const buildIndex = useSymbolStore((s) => s.buildIndex)
  const goToDefinition = useSymbolStore((s) => s.goToDefinition)
  const findReferences = useSymbolStore((s) => s.findReferences)
  const activePath = useEditorStore((s) => s.activePath)
  const renameOpen = useSymbolStore((s) => s.renameOpen)
  const setRenameOpen = useSymbolStore((s) => s.setRenameOpen)
  const prepareRename = useSymbolStore((s) => s.prepareRename)
  const [renameDraft, setRenameDraft] = useState('')

  useEffect(() => {
    if (renameOpen) setRenameDraft('')
  }, [renameOpen])

  const symbols = graph && activePath ? getSymbolsForFile(graph, activePath) : []

  async function navigate(sym: SymbolEntry) {
    if (!projectId) return
    await goToDefinition(
      projectId,
      sym.file,
      sym.location.line,
      sym.location.column
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      <header className="shrink-0 px-3 py-2 border-b border-bl-border/50 flex items-center gap-2">
        <Box className="h-3.5 w-3.5 text-bl-accent" />
        <span className="text-[11px] font-medium uppercase tracking-wide text-bl-muted">
          Symbols
        </span>
        <button
          type="button"
          disabled={!projectId || building}
          onClick={() => projectId && void buildIndex(projectId, true)}
          className="ml-auto text-bl-accent hover:opacity-80"
          title="Rebuild semantic index"
        >
          {building ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
        </button>
      </header>

      {renameOpen && activePath && projectId && (
        <div className="shrink-0 p-2 border-b border-bl-border/50 bg-bl-accent/5 space-y-1.5">
          <p className="text-[10px] text-bl-muted">Rename symbol (F2)</p>
          <input
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameDraft.trim()) {
                const tab = useEditorStore.getState().tabs.find((t) => t.path === activePath)
                const line = tab?.cursorLine ?? 1
                const col = tab?.cursorColumn ?? 1
                void prepareRename(projectId, activePath, line, col, renameDraft.trim())
              }
              if (e.key === 'Escape') setRenameOpen(false)
            }}
            placeholder="New name…"
            className="w-full rounded border border-bl-border bg-bl-bg px-2 py-1 text-xs"
            autoFocus
          />
          <RenamePreviewActions projectId={projectId} />
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2">
        {!activePath ? (
          <p className="text-xs text-bl-muted p-2">Open a file to see its symbol outline.</p>
        ) : symbols.length === 0 ? (
          <p className="text-xs text-bl-muted p-2">
            {building ? 'Indexing symbols…' : 'No symbols indexed for this file.'}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {symbols.map((sym) => (
              <li key={sym.id}>
                <button
                  type="button"
                  onClick={() => void navigate(sym)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    if (!projectId) return
                    void findReferences(
                      projectId,
                      sym.file,
                      sym.location.line,
                      sym.location.column
                    )
                    useDesktopStore.getState().openRightPanel('references')
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-bl-surface-2 text-left group"
                >
                  <ChevronRight className="h-3 w-3 text-bl-muted opacity-0 group-hover:opacity-100" />
                  <span
                    className={cn(
                      'font-mono text-[11px] truncate',
                      KIND_COLORS[sym.kind] ?? 'text-bl-text'
                    )}
                  >
                    {sym.name}
                  </span>
                  <span className="text-[9px] text-bl-muted ml-auto shrink-0">
                    {sym.kind}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function RenamePreviewActions({ projectId }: { projectId: string }) {
  const preview = useSymbolStore((s) => s.renamePreview)
  const setRenameOpen = useSymbolStore((s) => s.setRenameOpen)
  const applyRename = useSymbolStore((s) => s.applyRename)

  if (!preview) return null

  return (
    <div className="text-[10px] space-y-1">
      <p className="text-bl-muted">
        {preview.symbolName} → {preview.newName} ({preview.filesAffected} files,{' '}
        {preview.edits.length} edits)
      </p>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => void applyRename(projectId)}
          className="flex-1 px-2 py-0.5 rounded bg-bl-accent text-white"
        >
          Apply
        </button>
        <button
          type="button"
          onClick={() => setRenameOpen(false)}
          className="px-2 py-0.5 rounded bg-bl-surface-2"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
