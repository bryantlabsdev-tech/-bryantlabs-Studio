import { useCallback, useEffect, useState } from 'react'
import { GitBranch, RefreshCw } from 'lucide-react'
import { getElectronAPI } from '@/lib/electron/api'
import type { GitFileStatus } from '@/types/electron'
import { isElectronDesktop } from '@/lib/platform'
import { Button } from '@/components/ui/Button'
import { useToastStore } from '@/store/useToastStore'
import { cn } from '@/lib/utils'

interface GitPanelProps {
  projectId: string | null
  onOpenFile?: (path: string) => void
}

export function GitPanel({ projectId, onOpenFile }: GitPanelProps) {
  const [files, setFiles] = useState<GitFileStatus[]>([])
  const [branch, setBranch] = useState('')
  const [message, setMessage] = useState('')
  const [isRepo, setIsRepo] = useState(false)
  const toast = useToastStore((s) => s.push)

  const refresh = useCallback(async () => {
    if (!projectId || !isElectronDesktop()) return
    const api = getElectronAPI()
    const repo = await api?.gitIsRepo(projectId)
    setIsRepo(!!repo?.isRepo)
    if (!repo?.isRepo) {
      setFiles([])
      return
    }
    const st = await api?.gitStatus(projectId)
    if (st?.ok) {
      setFiles(st.files ?? [])
      setBranch(st.branch ?? '')
    }
  }, [projectId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!isElectronDesktop()) return null

  if (!isRepo) {
    return (
      <p className="text-xs text-bl-muted p-2">Not a git repository (link folder with .git)</p>
    )
  }

  async function commit() {
    if (!projectId || !message.trim()) return
    const res = await getElectronAPI()?.gitCommit(projectId, message)
    if (res?.ok) {
      toast('Committed', 'success')
      setMessage('')
      void refresh()
    } else toast(res?.error ?? 'Commit failed', 'error')
  }

  return (
    <div className="border-t border-bl-border flex flex-col max-h-48 shrink-0">
      <div className="flex items-center gap-2 px-2 py-1.5 text-xs bg-bl-surface">
        <GitBranch className="h-3.5 w-3.5" />
        <span className="font-mono truncate flex-1">{branch}</span>
        <button type="button" onClick={() => void refresh()} className="text-bl-muted hover:text-bl-text">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <ul className="overflow-y-auto flex-1 text-xs font-mono py-1">
        {files.length === 0 ? (
          <li className="px-2 text-bl-muted">Clean working tree</li>
        ) : (
          files.map((f) => (
            <li key={f.path} className="flex items-center gap-1 px-2 py-0.5 hover:bg-bl-surface-2">
              <span
                className={cn(
                  'shrink-0 w-4',
                  f.status === 'untracked' && 'text-bl-muted',
                  f.status === 'modified' && 'text-bl-warning',
                  f.status === 'added' && 'text-bl-success',
                  f.status === 'deleted' && 'text-bl-danger'
                )}
              >
                {f.staged ? 'S' : 'U'}
              </span>
              <button
                type="button"
                className="truncate flex-1 text-left"
                onClick={() => onOpenFile?.(f.path)}
              >
                {f.path}
              </button>
              <button
                type="button"
                className="text-bl-muted hover:text-bl-accent"
                onClick={() => getElectronAPI()?.gitStage(projectId!, f.path).then(() => refresh())}
              >
                +
              </button>
            </li>
          ))
        )}
      </ul>
      <div className="p-2 border-t border-bl-border space-y-1">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Commit message"
          className="w-full text-xs rounded border border-bl-border bg-bl-bg px-2 py-1"
        />
        <Button size="sm" type="button" className="w-full" onClick={() => void commit()} disabled={!message.trim()}>
          Commit (local only)
        </Button>
      </div>
    </div>
  )
}
