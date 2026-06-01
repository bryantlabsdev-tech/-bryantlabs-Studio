import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { FolderOpen, Plus, Save, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useEditorStore } from '@/store/useEditorStore'
import {
  newProjectAction,
  openFolderAction,
  openRecentFolderAction,
  saveActiveAction,
} from '@/lib/ide/file-actions'
import { getRecentFolders, type RecentFolderEntry } from '@/lib/ide/recent-folders'
import { isElectronDesktop } from '@/lib/platform'

export function ProjectToolbar() {
  const projects = useAppStore((s) => s.projects)
  const projectId = useAppStore((s) => s.activeProjectId)
  const setActiveProject = useAppStore((s) => s.setActiveProject)
  const project = useAppStore((s) =>
    projectId ? s.projects.find((p) => p.id === projectId) : undefined
  )
  const repoPath = useDesktopStore((s) => s.repoPath)
  const hasDirty = useEditorStore((s) => s.hasDirtyTabs())
  const [recents, setRecents] = useState<RecentFolderEntry[]>([])
  const [recentOpen, setRecentOpen] = useState(false)

  const loadRecents = useCallback(() => {
    void getRecentFolders().then(setRecents)
  }, [])

  useEffect(() => {
    loadRecents()
  }, [loadRecents, repoPath])

  if (!isElectronDesktop()) return null

  const repoLabel = repoPath?.split('/').pop() ?? null

  return (
    <div className="flex items-center gap-1 shrink-0">
      <ToolbarBtn title="New Project (⌘N)" onClick={() => newProjectAction()}>
        <Plus className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">New</span>
      </ToolbarBtn>
      <ToolbarBtn title="Open Folder (⌘O)" onClick={() => void openFolderAction()}>
        <FolderOpen className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">Open</span>
      </ToolbarBtn>
      <ToolbarBtn
        title="Save (⌘S)"
        onClick={() => void saveActiveAction()}
        disabled={!repoPath}
      >
        <Save className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">Save</span>
        {hasDirty && (
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 ml-0.5" aria-hidden />
        )}
      </ToolbarBtn>

      {projects.length > 0 ? (
        <select
          value={projectId ?? ''}
          onChange={(e) => setActiveProject(e.target.value)}
          className="hidden md:block max-w-[120px] h-7 rounded-md border border-bl-border/35 bg-[#0c0d12]/80 px-2 text-[11px] text-bl-text shrink-0"
          title="Active BLAI project"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      ) : null}

      <div className="relative hidden md:block">
        <button
          type="button"
          title={repoPath ?? 'No folder open'}
          onClick={() => setRecentOpen((o) => !o)}
          className={cn(
            'flex items-center gap-1 max-w-[200px] h-7 px-2 rounded-md border text-[11px] shrink-0 transition-colors',
            repoPath
              ? 'border-bl-border/35 bg-[#0c0d12]/80 text-bl-text hover:border-violet-500/30'
              : 'border-dashed border-bl-border/50 text-bl-muted hover:text-bl-text'
          )}
        >
          <span className="truncate font-mono">{repoLabel ?? 'No folder'}</span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
        </button>
        {recentOpen && (
          <>
            <div
              className="fixed inset-0 z-40"
              aria-hidden
              onClick={() => setRecentOpen(false)}
            />
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[240px] max-w-[320px] rounded-lg border border-bl-border bg-bl-surface shadow-xl py-1">
              <p className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-bl-muted">
                Recent folders
              </p>
              {recents.length === 0 ? (
                <p className="px-3 py-2 text-xs text-bl-muted">No recent folders</p>
              ) : (
                recents.slice(0, 10).map((r) => (
                  <button
                    key={r.path}
                    type="button"
                    className="w-full text-left px-3 py-2 text-xs hover:bg-bl-surface-2 truncate"
                    title={r.path}
                    onClick={() => {
                      setRecentOpen(false)
                      void openRecentFolderAction({
                        path: r.path,
                        projectId: r.projectId ?? projectId,
                      }).then(loadRecents)
                    }}
                  >
                    <span className="font-medium text-bl-text block truncate">
                      {r.name}
                    </span>
                    <span className="text-[10px] text-bl-muted font-mono truncate block">
                      {r.path}
                    </span>
                  </button>
                ))
              )}
              <button
                type="button"
                className="w-full text-left px-3 py-2 text-xs text-violet-300 hover:bg-bl-surface-2 border-t border-bl-border/40 mt-1"
                onClick={() => {
                  setRecentOpen(false)
                  void openFolderAction().then(loadRecents)
                }}
              >
                Open Folder…
              </button>
            </div>
          </>
        )}
      </div>

      {project?.name && repoLabel ? (
        <span className="hidden xl:inline text-[10px] text-bl-muted truncate max-w-[80px]">
          {project.name}
        </span>
      ) : null}
    </div>
  )
}

function ToolbarBtn({
  children,
  title,
  onClick,
  disabled,
}: {
  children: ReactNode
  title: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium transition-colors shrink-0',
        disabled
          ? 'opacity-40 cursor-not-allowed text-bl-muted'
          : 'text-bl-muted hover:bg-bl-surface-2/80 hover:text-bl-text border border-transparent hover:border-bl-border/40'
      )}
    >
      {children}
    </button>
  )
}
