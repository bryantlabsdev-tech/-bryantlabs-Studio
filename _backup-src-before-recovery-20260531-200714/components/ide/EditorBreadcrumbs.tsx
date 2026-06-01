import { useSymbolStore } from '@/store/useSymbolStore'
import { useEditorStore } from '@/store/useEditorStore'
import { getSymbolsForFile } from '@/lib/semantic/symbolGraph'
import { cn } from '@/lib/utils'

interface EditorBreadcrumbsProps {
  projectId: string | null
}

export function EditorBreadcrumbs({ projectId }: EditorBreadcrumbsProps) {
  const graph = useSymbolStore((s) => s.graph)
  const activePath = useEditorStore((s) => s.activePath)
  const tab = useEditorStore((s) =>
    activePath ? s.tabs.find((t) => t.path === activePath) : undefined
  )

  if (!activePath) return null

  const parts = activePath.split('/')
  const fileName = parts.pop() ?? activePath
  const dir = parts.join('/')

  const nearSymbol =
    graph && tab?.cursorLine
      ? getSymbolsForFile(graph, activePath).find(
          (s) => Math.abs(s.location.line - (tab.cursorLine ?? 0)) <= 2
        )
      : undefined

  return (
    <div className="shrink-0 flex items-center gap-1 px-3 py-1 border-b border-bl-border/40 bg-bl-bg/80 text-[10px] font-mono overflow-x-auto">
      {dir && <span className="text-bl-muted truncate max-w-[100px]">{dir}/</span>}
      <span className="text-bl-text font-medium">{fileName}</span>
      {tab?.cursorLine != null && (
        <>
          <span className="text-bl-muted">›</span>
          <span className="text-bl-muted">
            L{tab.cursorLine}:{tab.cursorColumn ?? 1}
          </span>
        </>
      )}
      {nearSymbol && (
        <>
          <span className="text-bl-muted">›</span>
          <span className={cn('text-bl-accent')}>{nearSymbol.name}</span>
        </>
      )}
      {projectId && graph && (
        <span className="ml-auto text-bl-muted shrink-0">
          {graph.symbols.length} syms
        </span>
      )}
    </div>
  )
}
