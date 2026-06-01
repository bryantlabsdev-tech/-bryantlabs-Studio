import { Menu, PanelRight } from 'lucide-react'
import { Outlet, useLocation } from 'react-router-dom'
import { ActivityBar } from './ActivityBar'
import { IdeTopBar } from './IdeTopBar'
import { useDesktopStore } from '@/store/useDesktopStore'
import { isElectronDesktop } from '@/lib/platform'
import { useShellShortcuts } from '@/hooks/useShellShortcuts'
import { LocalFirstBanner } from '@/components/agent/LocalFirstBanner'

export function Layout() {
  const toggleRightPanel = useDesktopStore((s) => s.toggleRightPanel)
  const location = useLocation()
  const onAgent = location.pathname.startsWith('/agent')

  useShellShortcuts(true)

  return (
    <div className="app-shell flex bg-[#050608] text-[13px]">
      <ActivityBar />

      <div className="app-shell-main flex min-w-0 flex-1 flex-col min-h-0 ide-shell">
        <IdeTopBar />
        <LocalFirstBanner />
        <header className="flex md:hidden items-center gap-2 border-b border-bl-border/80 bg-bl-surface px-3 py-2 shrink-0">
          <span className="text-sm font-semibold truncate flex-1">BryantLabs Agent</span>
          {isElectronDesktop() && onAgent && (
            <button
              type="button"
              onClick={() => toggleRightPanel()}
              className="rounded-lg p-2 text-bl-muted hover:bg-bl-surface-2"
              aria-label="Toggle explorer"
            >
              <PanelRight className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            className="rounded-lg p-2 text-bl-muted hover:bg-bl-surface-2 md:hidden"
            aria-label="Menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>
        <main className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
