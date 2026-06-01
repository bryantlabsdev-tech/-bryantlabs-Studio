import { Link } from 'react-router-dom'
import { FolderGit2 } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

interface RepoStatusBarProps {
  projectId: string | null
  className?: string
}

export function RepoStatusBar({ projectId, className }: RepoStatusBarProps) {
  const meta = useAppStore((s) =>
    projectId ? s.repoMetaByProject[projectId] : undefined
  )
  const scanning = useAppStore((s) => s.repoScanCount)

  if (!projectId) return null

  const label =
    scanning !== null
      ? `Indexing… ${scanning} files`
      : meta?.status === 'ready'
        ? `Repo: ${meta.fileCount} files`
        : 'No repo linked'

  return (
    <Link
      to="/repository"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
        meta?.status === 'ready'
          ? 'border-bl-success/30 bg-bl-success/10 text-bl-success hover:bg-bl-success/20'
          : 'border-bl-border bg-bl-surface-2 text-bl-muted hover:text-bl-text',
        className
      )}
      title="Manage local repository index"
    >
      <FolderGit2 className="h-3.5 w-3.5" />
      {label}
    </Link>
  )
}
