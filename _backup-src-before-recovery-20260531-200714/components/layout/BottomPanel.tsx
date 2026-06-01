import { ResizeHandle } from '@/components/layout/ResizeHandle'
import {
  ChevronDown,
  ChevronUp,
  Terminal,
  ScrollText,
  AlertCircle,
} from 'lucide-react'
import { useDesktopStore, type BottomPanelTab } from '@/store/useDesktopStore'
import { TerminalPanel } from '@/components/agent/desktop/TerminalPanel'
import { DevServerLogs } from '@/components/agent/desktop/DevServerLogs'
import { DiagnosticsPanel } from '@/components/workspace/DiagnosticsPanel'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { DevServerControls } from '@/components/agent/desktop/DevServerControls'
import { cn } from '@/lib/utils'

const TABS: { id: BottomPanelTab; label: string; icon: typeof Terminal }[] = [
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'logs', label: 'Dev Logs', icon: ScrollText },
  { id: 'problems', label: 'Problems', icon: AlertCircle },
]

interface BottomPanelProps {
  projectId: string | null
  /** Docked under the center workspace column (editor area), not full app width. */
  workspaceDock?: boolean
}

export function BottomPanel({ projectId, workspaceDock }: BottomPanelProps) {
  const bottomTab = useDesktopStore((s) => s.bottomTab)
  const setBottomTab = useDesktopStore((s) => s.setBottomTab)
  const bottomPanelOpen = useDesktopStore((s) => s.bottomPanelOpen)
  const setBottomPanelOpen = useDesktopStore((s) => s.setBottomPanelOpen)
  const bottomPanelHeight = useDesktopStore((s) => s.bottomPanelHeight)
  const setBottomPanelHeight = useDesktopStore((s) => s.setBottomPanelHeight)
  const diagCount = useWorkspaceStore((s) => s.diagnostics.length)

  const panelHeight = bottomPanelOpen ? bottomPanelHeight : 24

  return (
    <div
      className={cn(
        'ide-panel-terminal relative shrink-0 flex flex-col border-t border-bl-border/20',
        workspaceDock && 'w-full'
      )}
      style={{ height: panelHeight }}
    >
      {bottomPanelOpen && (
        <ResizeHandle
          axis="horizontal"
          invert
          getValue={() => useDesktopStore.getState().bottomPanelHeight}
          onChange={setBottomPanelHeight}
          className="absolute left-0 right-0 top-0 z-10"
          title="Resize terminal"
        />
      )}

      <div className="shrink-0 flex items-center gap-0.5 px-1 h-5 border-b border-bl-border/15">
        {!bottomPanelOpen && (
          <button
            type="button"
            onClick={() => setBottomPanelOpen(true)}
            className="p-1 text-bl-muted hover:text-bl-text"
            title="Expand panel"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
        )}
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setBottomTab(id)
              if (!bottomPanelOpen) setBottomPanelOpen(true)
            }}
            className={cn(
              'ide-tab flex items-center gap-1 px-2 h-5 text-[10px]',
              bottomTab === id && 'ide-tab-active'
            )}
          >
            <Icon className="h-3 w-3 opacity-70" />
            {label}
            {id === 'problems' && diagCount > 0 && (
              <span className="min-w-[14px] h-3.5 px-1 rounded-full bg-red-500/90 text-[9px] text-white font-semibold leading-none">
                {diagCount > 9 ? '9+' : diagCount}
              </span>
            )}
          </button>
        ))}
        <div className="flex-1" />
        {bottomPanelOpen && (
          <button
            type="button"
            onClick={() => setBottomPanelOpen(false)}
            className="p-1 text-bl-muted hover:text-bl-text rounded"
            title="Collapse"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className={cn('flex flex-col min-h-0 flex-1', !bottomPanelOpen && 'hidden')}>
        {bottomTab === 'logs' && <DevServerControls projectId={projectId} />}

        <div className="flex-1 min-h-0 overflow-hidden relative">
          <TerminalPanel
            projectId={projectId}
            visible={bottomPanelOpen && bottomTab === 'terminal'}
          />
          <div className={cn('absolute inset-0', bottomTab !== 'logs' && 'hidden')}>
            <DevServerLogs projectId={projectId} />
          </div>
          <div className={cn('absolute inset-0', bottomTab !== 'problems' && 'hidden')}>
            <DiagnosticsPanel projectId={projectId} />
          </div>
        </div>
      </div>
    </div>
  )
}
