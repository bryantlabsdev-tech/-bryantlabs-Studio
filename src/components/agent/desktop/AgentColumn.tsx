import type { ReactNode } from 'react'
import { PanelLeftOpen } from 'lucide-react'
import { ResizeHandle } from '@/components/layout/ResizeHandle'
import { useDesktopStore } from '@/store/useDesktopStore'
import { cn } from '@/lib/utils'

interface AgentColumnProps {
  children: ReactNode
}

/** Left AI sidebar — conversation, stream, composer only (no terminal). */
export function AgentColumn({ children }: AgentColumnProps) {
  const agentPanelOpen = useDesktopStore((s) => s.agentPanelOpen)
  const agentPanelWidth = useDesktopStore((s) => s.agentPanelWidth)
  const setAgentPanelOpen = useDesktopStore((s) => s.setAgentPanelOpen)
  const setAgentPanelWidth = useDesktopStore((s) => s.setAgentPanelWidth)

  if (!agentPanelOpen) {
    return (
      <div className="ide-panel-agent-rail shrink-0 flex flex-col border-r border-bl-border/20 w-9 items-center py-1 gap-1">
        <button
          type="button"
          title="Show agent panel"
          onClick={() => setAgentPanelOpen(true)}
          className="p-1.5 text-bl-muted hover:text-bl-text rounded hover:bg-white/5"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </div>
    )
  }

  return (
    <aside
      className="ide-panel-agent-rail relative shrink-0 flex flex-col min-h-0 border-r border-bl-border/20"
      style={{ width: agentPanelWidth }}
    >
      <ResizeHandle
        axis="vertical"
        invert
        getValue={() => useDesktopStore.getState().agentPanelWidth}
        onChange={setAgentPanelWidth}
        className="absolute right-0 top-0 bottom-0 z-20"
        title="Resize agent panel"
      />

      <div className={cn('flex flex-1 flex-col min-h-0 overflow-hidden')}>{children}</div>
    </aside>
  )
}
