import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'

interface RelatedFilesPanelProps {
  projectId: string | null
}

export function RelatedFilesPanel({ projectId }: RelatedFilesPanelProps) {
  const relatedFiles = useWorkspaceStore((s) => s.relatedFiles)
  const activePath = useEditorStore((s) => s.activePath)
  const openFile = useEditorStore((s) => s.openFile)

  if (!activePath) {
    return (
      <p className="p-4 text-sm text-bl-muted">
        Open a file in the editor to see import-graph related files.
      </p>
    )
  }

  if (!relatedFiles.length) {
    return (
      <p className="p-4 text-sm text-bl-muted">
        No related files in repo graph for <code className="text-xs">{activePath}</code>.
        Rescan the repository if needed.
      </p>
    )
  }

  return (
    <ul className="p-2 space-y-1 overflow-y-auto h-full">
      {relatedFiles.map((r) => (
        <li key={r.path}>
          <button
            type="button"
            disabled={!projectId}
            onClick={() => projectId && void openFile(projectId, r.path)}
            className="w-full text-left rounded-md px-2 py-1.5 hover:bg-bl-surface-2 transition-colors"
          >
            <span className="block text-[11px] font-mono text-bl-text truncate">{r.path}</span>
            <span className="block text-[10px] text-bl-muted truncate">{r.reason}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
