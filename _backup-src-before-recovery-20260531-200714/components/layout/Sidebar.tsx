import { NavLink } from 'react-router-dom'
import {
  MessageSquare,
  FolderKanban,
  Terminal,
  Code2,
  FolderGit2,
  Settings,
  X,
  Zap,
  Cpu,
  Bot,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store/useAppStore'
import { OllamaStatusBadge } from '@/components/ollama/OllamaStatusBadge'
import { useOllama } from '@/hooks/useOllama'
import { isElectronDesktop } from '@/lib/platform'

const NAV = [
  { to: '/', label: 'Assistant', icon: MessageSquare },
  { to: '/agent', label: 'BryantLabs Agent', icon: Bot },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/prompts', label: 'Prompt Generator', icon: Terminal },
  { to: '/code', label: 'Code Helper', icon: Code2 },
  { to: '/repository', label: 'Repository', icon: FolderGit2 },
  { to: '/setup', label: 'Ollama Setup', icon: Cpu },
  { to: '/settings', label: 'Settings', icon: Settings },
]

interface SidebarProps {
  mobile?: boolean
  onClose?: () => void
}

export function Sidebar({ mobile, onClose }: SidebarProps) {
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const setActiveProject = useAppStore((s) => s.setActiveProject)
  const { status: ollamaStatus } = useOllama()

  return (
    <aside
      className={cn(
        'flex h-full flex-col border-r border-bl-border bg-bl-surface',
        mobile ? 'w-full max-w-xs' : 'w-64 shrink-0 hidden md:flex'
      )}
    >
      <div className="flex items-center gap-3 border-b border-bl-border px-4 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-bl-accent">
          <Zap className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-bl-text truncate">BryantLabs Agent</p>
          <p className="text-xs text-bl-muted truncate">Local AI · Ollama</p>
        </div>
        {mobile && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onClose}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-bl-accent/15 text-bl-accent-hover'
                  : 'text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </NavLink>
        ))}

        <div className="pt-4 pb-1 px-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-bl-muted">
            Active Project
          </p>
        </div>
        <div className="space-y-0.5 max-h-48 overflow-y-auto">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActiveProject(p.id)}
              className={cn(
                'w-full text-left rounded-lg px-3 py-2 text-sm truncate transition-colors',
                activeProjectId === p.id
                  ? 'bg-bl-surface-2 text-bl-text font-medium'
                  : 'text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text'
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      </nav>

      <div className="border-t border-bl-border p-3 space-y-2">
        <div className="flex justify-center">
          <OllamaStatusBadge status={ollamaStatus} />
        </div>
        <p className="text-[10px] text-bl-muted text-center">
          100% local · Free · Ollama
          {isElectronDesktop() && ' · Mac app'}
        </p>
      </div>
    </aside>
  )
}
