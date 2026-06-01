import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Search,
  PanelRight,
  PanelBottom,
  Settings,
  Command,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useCommandPaletteStore } from '@/store/useCommandPaletteStore'
import { isElectronDesktop } from '@/lib/platform'
import { ProjectToolbar } from '@/components/layout/ProjectToolbar'

export function IdeTopBar() {
  const location = useLocation()
  const onAgent = location.pathname.startsWith('/agent')
  const toggleRight = useDesktopStore((s) => s.toggleRightPanel)
  const bottomOpen = useDesktopStore((s) => s.bottomPanelOpen)
  const setBottomOpen = useDesktopStore((s) => s.setBottomPanelOpen)
  const setOpen = useCommandPaletteStore((s) => s.setOpen)

  if (!onAgent || !isElectronDesktop()) return null

  return (
    <header className="ide-top-bar shrink-0 flex items-center h-9 px-2 gap-2 border-b border-bl-border/30 bg-[#08090d]/95">
      <div className="w-[72px] shrink-0 ide-titlebar-spacer" aria-hidden />

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ide-command-pill flex-1 max-w-md mx-auto flex items-center gap-2 px-3 h-7 rounded-md border border-bl-border/40 bg-[#0c0d12]/90 text-[11px] text-bl-muted hover:border-violet-500/30 hover:text-bl-text transition-colors"
      >
        <Search className="h-3.5 w-3.5 shrink-0 opacity-60" />
        <span className="truncate">Search BryantLabs Agent…</span>
        <kbd className="ml-auto hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-bl-border/50 bg-bl-surface/50 text-[9px] font-mono opacity-70">
          <Command className="h-2.5 w-2.5" />K
        </kbd>
      </button>

      <ProjectToolbar />

      <div className="flex-1 min-w-2" />

      <div className="flex items-center gap-0.5 shrink-0">
        <TopIconButton
          title={bottomOpen ? 'Hide bottom panel' : 'Show bottom panel'}
          onClick={() => setBottomOpen(!bottomOpen)}
          active={bottomOpen}
        >
          <PanelBottom className="h-3.5 w-3.5" />
        </TopIconButton>
        <TopIconButton title="Toggle explorer" onClick={() => toggleRight()}>
          <PanelRight className="h-3.5 w-3.5" />
        </TopIconButton>
        <TopIconButton
          title="Settings"
          onClick={() => useDesktopStore.getState().setCenterTab('settings')}
        >
          <Settings className="h-3.5 w-3.5" />
        </TopIconButton>
      </div>
    </header>
  )
}

function TopIconButton({
  children,
  title,
  onClick,
  active,
}: {
  children: ReactNode
  title: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'flex h-7 w-7 items-center justify-center rounded-md text-bl-muted transition-colors',
        active ? 'bg-violet-500/15 text-violet-300' : 'hover:bg-bl-surface-2/80 hover:text-bl-text'
      )}
    >
      {children}
    </button>
  )
}
