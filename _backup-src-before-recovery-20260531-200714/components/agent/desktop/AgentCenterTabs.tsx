import { PanelRight, PanelRightClose } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDesktopStore, type AgentCenterTab } from '@/store/useDesktopStore'

const TABS: { id: AgentCenterTab; label: string }[] = [
  { id: 'editor', label: 'Editor' },
  { id: 'preview', label: 'Preview' },
]

export function AgentCenterTabs() {
  const centerTab = useDesktopStore((s) => s.centerTab)
  const setCenterTab = useDesktopStore((s) => s.setCenterTab)
  const rightPanelOpen = useDesktopStore((s) => s.rightPanelOpen)
  const toggleRightPanel = useDesktopStore((s) => s.toggleRightPanel)

  return (
    <div className="shrink-0 flex items-center border-b border-bl-border/20 ide-workspace-tabs h-6 px-0.5">
      <div className="flex items-center min-w-0 overflow-x-auto ide-tab-strip">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setCenterTab(t.id)}
            className={cn('ide-center-tab', centerTab === t.id && 'ide-center-tab-active')}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-w-2" />

      <button
        type="button"
        title={rightPanelOpen ? 'Hide side panel' : 'Show side panel'}
        onClick={() => toggleRightPanel()}
        className="flex h-6 w-6 mr-0.5 items-center justify-center rounded text-bl-muted hover:text-bl-text hover:bg-white/[0.04] transition-colors"
      >
        {rightPanelOpen ? (
          <PanelRightClose className="h-3.5 w-3.5" />
        ) : (
          <PanelRight className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  )
}
