import { FileCode } from 'lucide-react'
import { useSymbolStore } from '@/store/useSymbolStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'

interface ReferencesPanelProps {
  projectId: string | null
}

export function ReferencesPanel({ projectId }: ReferencesPanelProps) {
  const references = useSymbolStore((s) => s.references)
  const query = useSymbolStore((s) => s.referencesQuery)
  const goToDefinition = useSymbolStore((s) => s.goToDefinition)
  const openFile = useEditorStore((s) => s.openFile)

  const byFile = references.reduce<Record<string, typeof references>>((acc, r) => {
    if (!acc[r.file]) acc[r.file] = []
    acc[r.file].push(r)
    return acc
  }, {})

  async function jump(file: string, line: number, column: number) {
    if (!projectId) return
    try {
      await openFile(projectId, file)
      useEditorStore.getState().updateCursor(file, line, column)
      useDesktopStore.getState().setCenterTab('editor')
    } catch {
      await goToDefinition(projectId, file, line, column)
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      <header className="shrink-0 px-3 py-2 border-b border-bl-border/50">
        <p className="text-[11px] font-medium uppercase tracking-wide text-bl-muted">
          References
        </p>
        {query && (
          <p className="text-xs text-bl-accent mt-0.5 truncate" title={query}>
            {query}
          </p>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-2">
        {references.length === 0 ? (
          <p className="text-xs text-bl-muted p-2">
            Right-click → Find references, or press Shift+F12 in the editor.
          </p>
        ) : (
          <div className="space-y-3">
            {Object.entries(byFile).map(([file, refs]) => (
              <section key={file}>
                <p className="text-[10px] font-mono text-bl-muted mb-1 flex items-center gap-1">
                  <FileCode className="h-3 w-3" />
                  {file.split('/').pop()}
                </p>
                <ul className="space-y-0.5">
                  {refs.map((r, i) => (
                    <li key={`${r.line}-${i}`}>
                      <button
                        type="button"
                        onClick={() => void jump(r.file, r.line, r.column)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-bl-surface-2"
                      >
                        <span className="text-[10px] text-bl-muted">
                          {r.isDefinition ? 'def' : 'ref'} L{r.line}
                        </span>
                        <p className="text-[10px] font-mono text-bl-text/80 truncate">
                          {r.preview}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
