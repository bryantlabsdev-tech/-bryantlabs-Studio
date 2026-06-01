import { useCallback, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useShellStore, type ActivityId } from '@/store/useShellStore'
import { cn } from '@/lib/utils'

const TITLES: Record<ActivityId, string> = {
  assistant: 'Assistant',
  agent: 'Agent',
  projects: 'Projects',
  repository: 'Explorer',
  git: 'Source Control',
  preview: 'Preview',
  settings: 'Settings',
}

interface ShellDrawerProps {
  children: ReactNode
}

export function ShellDrawer({ children }: ShellDrawerProps) {
  const drawerOpen = useShellStore((s) => s.drawerOpen)
  const drawerWidth = useShellStore((s) => s.drawerWidth)
  const activeActivity = useShellStore((s) => s.activeActivity)
  const closeDrawer = useShellStore((s) => s.closeDrawer)
  const setDrawerWidth = useShellStore((s) => s.setDrawerWidth)
  const dragging = useRef(false)

  const onResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      dragging.current = true
      const startX = e.clientX
      const startW = drawerWidth

      function onMove(ev: MouseEvent) {
        if (!dragging.current) return
        const delta = ev.clientX - startX
        setDrawerWidth(startW + delta)
      }

      function onUp() {
        dragging.current = false
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }

      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [drawerWidth, setDrawerWidth]
  )

  const title = activeActivity ? TITLES[activeActivity] : 'Panel'

  return (
    <div
      className={cn(
        'relative flex shrink-0 flex-col overflow-hidden border-r border-bl-border bg-bl-bg transition-[width] duration-200 ease-out',
        drawerOpen ? 'opacity-100' : 'w-0 opacity-0 pointer-events-none border-r-0'
      )}
      style={{ width: drawerOpen ? drawerWidth : 0 }}
      aria-hidden={!drawerOpen}
    >
      {drawerOpen && (
        <>
          <header className="flex shrink-0 items-center gap-2 border-b border-bl-border bg-bl-surface px-3 py-2">
            <h2 className="flex-1 text-xs font-semibold uppercase tracking-wide text-bl-text truncate">
              {title}
            </h2>
            <button
              type="button"
              onClick={closeDrawer}
              className="rounded p-1 text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text"
              aria-label="Close panel"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</div>
          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={onResizeStart}
            className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-bl-accent/30 active:bg-bl-accent/50 z-10"
            title="Resize panel"
          />
        </>
      )}
    </div>
  )
}

export function getDrawerTitle(id: ActivityId): string {
  return TITLES[id]
}
