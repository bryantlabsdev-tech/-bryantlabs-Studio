import { useEffect, useState } from 'react'
import { FileCode, FolderOpen } from 'lucide-react'
import { db } from '@/db/database'
import { cn } from '@/lib/utils'

interface AgentFileTreeProps {
  projectId: string | null
  highlightPaths?: string[]
  onSelectPath?: (path: string) => void
}

export function AgentFileTree({
  projectId,
  highlightPaths = [],
  onSelectPath,
}: AgentFileTreeProps) {
  const [paths, setPaths] = useState<string[]>([])
  const highlight = new Set(highlightPaths)

  useEffect(() => {
    if (!projectId) {
      setPaths([])
      return
    }
    db.repoFiles
      .where('projectId')
      .equals(projectId)
      .toArray()
      .then((files) => {
        setPaths(files.map((f) => f.path).sort())
      })
  }, [projectId])

  const byDir = paths.reduce<Record<string, string[]>>((acc, p) => {
    const parts = p.split('/')
    const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '.'
    if (!acc[dir]) acc[dir] = []
    acc[dir].push(p)
    return acc
  }, {})

  if (!projectId) {
    return (
      <p className="text-xs text-bl-muted p-3">Link a repo on the Repository page first.</p>
    )
  }

  if (paths.length === 0) {
    return (
      <p className="text-xs text-bl-muted p-3">No indexed files. Run Scan on Repository.</p>
    )
  }

  return (
    <div className="overflow-y-auto h-full text-xs font-mono p-2 space-y-2">
      <p className="text-[10px] uppercase text-bl-muted font-sans font-semibold px-1 flex items-center gap-1">
        <FolderOpen className="h-3 w-3" />
        Indexed ({paths.length})
      </p>
      {Object.entries(byDir)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, 80)
        .map(([dir, files]) => (
          <div key={dir}>
            <p className="text-bl-muted px-1 truncate">{dir}/</p>
            {files.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onSelectPath?.(p)}
                className={cn(
                  'w-full text-left flex items-center gap-1 px-2 py-0.5 rounded truncate hover:bg-bl-surface-2',
                  highlight.has(p) && 'bg-bl-accent/15 text-bl-accent-hover'
                )}
              >
                <FileCode className="h-3 w-3 shrink-0 opacity-60" />
                {p.split('/').pop()}
              </button>
            ))}
          </div>
        ))}
    </div>
  )
}
