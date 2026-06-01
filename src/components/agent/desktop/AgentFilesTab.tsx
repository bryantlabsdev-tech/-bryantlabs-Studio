import { useState } from 'react'
import { db } from '@/db/database'
import { cn } from '@/lib/utils'

interface AgentFilesTabProps {
  projectId: string | null
  highlightPaths: string[]
}

export function AgentFilesTab({ projectId, highlightPaths }: AgentFilesTabProps) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [content, setContent] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function loadFile(path: string) {
    if (!projectId) return
    setLoading(true)
    setSelectedPath(path)
    const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
    const match = files.find((f) => f.path === path)
    setContent(match?.content ?? '(file not in index — rescan repository)')
    setLoading(false)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="w-48 shrink-0 border-r border-bl-border overflow-y-auto p-2 text-xs font-mono">
        <p className="text-bl-muted uppercase text-[10px] mb-2">Indexed files</p>
        {highlightPaths.length === 0 ? (
          <p className="text-bl-muted">Plan/patch files appear here.</p>
        ) : (
          highlightPaths.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => loadFile(p)}
              className={cn(
                'block w-full text-left truncate py-1 px-1 rounded hover:bg-bl-surface-2',
                selectedPath === p && 'bg-bl-accent/15 text-bl-accent'
              )}
            >
              {p}
            </button>
          ))
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-3">
        {loading && <p className="text-sm text-bl-muted">Loading…</p>}
        {!selectedPath && !loading && (
          <p className="text-sm text-bl-muted">Select a file from the list or file tree.</p>
        )}
        {selectedPath && content != null && (
          <>
            <p className="text-xs font-mono text-bl-accent mb-2">{selectedPath}</p>
            <pre className="text-xs leading-relaxed whitespace-pre-wrap font-mono bg-bl-surface-2 border border-bl-border rounded-lg p-3">
              {content.slice(0, 50000)}
              {content.length > 50000 && '\n\n… truncated …'}
            </pre>
          </>
        )}
      </div>
    </div>
  )
}
