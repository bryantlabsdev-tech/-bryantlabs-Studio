import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  MessageSquare,
  Terminal,
  Code2,
  Cpu,
  Bot,
  ExternalLink,
  RefreshCw,
  Plus,
} from 'lucide-react'
import { useNewProjectDialogStore } from '@/store/useNewProjectDialogStore'
import { useShellStore, type ActivityId } from '@/store/useShellStore'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useEditorStore } from '@/store/useEditorStore'
import { GitPanel } from '@/components/ide/GitPanel'
import { OllamaStatusBadge } from '@/components/ollama/OllamaStatusBadge'
import { useOllama } from '@/hooks/useOllama'
import { isElectronDesktop } from '@/lib/platform'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

const QUICK_NAV = [
  { to: '/prompts', label: 'Prompt Generator', icon: Terminal },
  { to: '/code', label: 'Code Helper', icon: Code2 },
  { to: '/setup', label: 'Ollama Setup', icon: Cpu },
]

export function DrawerContent() {
  const activeActivity = useShellStore((s) => s.activeActivity)
  if (!activeActivity) return null
  return <DrawerPanel activity={activeActivity} />
}

function DrawerPanel({ activity }: { activity: ActivityId }) {
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const setActiveProject = useAppStore((s) => s.setActiveProject)
  const repoMeta = useAppStore((s) =>
    activeProjectId ? s.repoMetaByProject[activeProjectId] : undefined
  )
  const { status: ollamaStatus } = useOllama()
  const navigate = useNavigate()
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const setPreviewUrl = useDesktopStore((s) => s.setPreviewUrl)
  const setCenterTab = useDesktopStore((s) => s.setCenterTab)
  const bumpPreviewReload = useDesktopStore((s) => s.bumpPreviewReload)
  const openNewProject = useNewProjectDialogStore((s) => s.openDialog)

  const projectId = activeProjectId ?? null

  if (activity === 'assistant') {
    return (
      <div className="flex flex-col h-full min-h-0 p-2 gap-2 overflow-y-auto">
        <p className="text-xs text-bl-muted px-1">
          Local AI assistant powered by Ollama on your Mac.
        </p>
        <Link
          to="/"
          className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium bg-bl-accent/15 text-bl-accent hover:bg-bl-accent/20"
        >
          <MessageSquare className="h-4 w-4" />
          Open Assistant
        </Link>
        <div className="space-y-0.5">
          {QUICK_NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text"
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Link>
          ))}
        </div>
        <div className="mt-auto pt-2 border-t border-bl-border flex justify-center">
          <OllamaStatusBadge status={ollamaStatus} />
        </div>
      </div>
    )
  }

  if (activity === 'agent') {
    return (
      <div className="flex flex-col h-full min-h-0 p-2 gap-2 overflow-y-auto">
        <p className="text-xs text-bl-muted px-1">
          Plan → approve → patch → diff → apply. Indexed paths only.
        </p>
        <Button
          size="sm"
          type="button"
          className="w-full"
          onClick={() => {
            navigate('/agent')
            useDesktopStore.getState().setAgentPanelOpen(true)
          }}
        >
          <Bot className="h-3.5 w-3.5" />
          Open Agent workspace
        </Button>
        <Link
          to="/repository"
          className="text-xs text-bl-accent hover:underline px-1"
        >
          Repository indexing →
        </Link>
      </div>
    )
  }

  if (activity === 'projects') {
    return (
      <div className="flex flex-col h-full min-h-0 overflow-y-auto p-2">
        <div className="flex items-center justify-between mb-2 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-bl-muted">
            Active project
          </span>
          <Link to="/projects" className="text-[10px] text-bl-accent hover:underline">
            Manage
          </Link>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full mb-2"
          onClick={() => openNewProject()}
        >
          <Plus className="h-3.5 w-3.5" />
          New project
        </Button>
        <div className="space-y-0.5">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActiveProject(p.id)}
              className={cn(
                'w-full text-left rounded-md px-2 py-1.5 text-xs truncate transition-colors',
                activeProjectId === p.id
                  ? 'bg-bl-accent/15 text-bl-accent font-medium'
                  : 'text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text'
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>
    )
  }

  if (activity === 'repository') {
    if (!projectId) {
      return (
        <DrawerEmpty message="Select a project in Projects panel first." />
      )
    }
    if (!repoMeta?.fileCount) {
      return (
        <DrawerEmpty
          message="No indexed files yet."
          action={
            <Link to="/repository" className="text-xs text-bl-accent hover:underline">
              Scan repository →
            </Link>
          }
        />
      )
    }
    return (
      <div className="flex flex-col h-full min-h-0 p-3 gap-3">
        <p className="text-xs text-bl-muted">
          <span className="font-mono text-bl-text">{repoMeta.folderName}</span>
          {' · '}
          {repoMeta.fileCount} indexed files
        </p>
        <Button
          size="sm"
          type="button"
          className="w-full"
          onClick={() => {
            navigate('/agent')
            useDesktopStore.getState().openRightPanel('explorer')
            useDesktopStore.getState().setCenterTab('editor')
          }}
        >
          Open file explorer →
        </Button>
        <Link
          to="/repository"
          className="text-xs text-bl-accent hover:underline"
        >
          Manage indexing & rescan
        </Link>
      </div>
    )
  }

  if (activity === 'git') {
    if (!isElectronDesktop()) {
      return (
        <DrawerEmpty message="Git panel is available in the desktop app only." />
      )
    }
    return (
      <div className="flex flex-col h-full min-h-0 overflow-hidden">
        <GitPanel
          projectId={projectId}
          onOpenFile={async (path) => {
            if (!projectId) return
            await useEditorStore.getState().openFile(projectId, path)
            setCenterTab('editor')
            navigate('/agent')
          }}
        />
      </div>
    )
  }

  if (activity === 'preview') {
    return (
      <div className="flex flex-col h-full min-h-0 p-2 gap-2 overflow-y-auto">
        {!isElectronDesktop() && (
          <p className="text-xs text-bl-muted">Preview runs in the desktop app.</p>
        )}
        <label className="text-[10px] uppercase tracking-wide text-bl-muted font-semibold">
          URL
        </label>
        <input
          type="url"
          value={previewUrl}
          onChange={(e) => setPreviewUrl(e.target.value)}
          className="w-full rounded-md border border-bl-border bg-bl-surface px-2 py-1.5 text-xs font-mono"
        />
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="secondary"
            type="button"
            onClick={() => bumpPreviewReload()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload
          </Button>
          <Button
            size="sm"
            type="button"
            onClick={() => {
              navigate('/agent')
              setCenterTab('preview')
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open preview
          </Button>
        </div>
      </div>
    )
  }

  if (activity === 'settings') {
    return (
      <div className="flex flex-col h-full min-h-0 p-2 gap-1 overflow-y-auto">
        <Link
          to="/settings"
          className="rounded-lg px-2 py-2 text-sm font-medium bg-bl-accent/15 text-bl-accent"
        >
          App settings
        </Link>
        {isElectronDesktop() && (
          <button
            type="button"
            onClick={() => {
              navigate('/agent')
              setCenterTab('settings')
            }}
            className="rounded-lg px-2 py-1.5 text-xs text-left text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text"
          >
            Agent workspace settings
          </button>
        )}
        <Link
          to="/setup"
          className="rounded-lg px-2 py-1.5 text-xs text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text"
        >
          Ollama setup
        </Link>
      </div>
    )
  }

  return null
}

function DrawerEmpty({
  message,
  action,
}: {
  message: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center h-full p-4 text-center gap-2">
      <p className="text-xs text-bl-muted">{message}</p>
      {action}
    </div>
  )
}
