import type { ReactNode } from 'react'
import { ResizeHandle } from '@/components/layout/ResizeHandle'
import { Files, GitCompare, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { CURSOR_LITE_MODE } from '@/config/cursor-lite'
import { cn } from '@/lib/utils'
import { useDesktopStore, type RightPanelTab } from '@/store/useDesktopStore'
import { FileExplorer } from '@/components/ide/FileExplorer'
import { PatchDiffPanel } from '@/components/ide/PatchDiffPanel'
import type { AgentPatch } from '@/types/agent'

export interface RightExplorerProps {
  projectId: string | null
  highlightPaths: string[]
  patches: AgentPatch[]
  selectedPatchId: string | null
  onSelectPatch: (id: string) => void
  onAskAboutFile?: (path: string) => void
  onRescan?: () => void | Promise<void>
}

const TABS: { id: RightPanelTab; label: string; icon: typeof Files; short?: string }[] =
  CURSOR_LITE_MODE
    ? [
        { id: 'explorer', label: 'Explorer', icon: Files },
        { id: 'diff', label: 'Diff', icon: GitCompare },
      ]
    : [
        { id: 'explorer', label: 'Explorer', icon: Files },
        { id: 'diff', label: 'Diff', icon: GitCompare },
      ]

export function RightExplorer(props: RightExplorerProps) {
  const {
    projectId,
    highlightPaths,
    patches,
    selectedPatchId,
    onSelectPatch,
    onAskAboutFile,
    onRescan,
  } = props

  const rightPanelOpen = useDesktopStore((s) => s.rightPanelOpen)
  const rightPanelTab = useDesktopStore((s) => s.rightPanelTab)
  const rightPanelWidth = useDesktopStore((s) => s.rightPanelWidth)
  const setRightPanelTab = useDesktopStore((s) => s.setRightPanelTab)
  const setRightPanelOpen = useDesktopStore((s) => s.setRightPanelOpen)
  const setRightPanelWidth = useDesktopStore((s) => s.setRightPanelWidth)
  const patchCount = patches.length

  if (!rightPanelOpen) {
    return (
      <div className="ide-right-rail shrink-0 flex flex-col border-l border-bl-border/60 bg-[#0d0e14] w-10 items-center py-2 gap-1 transition-all duration-200">
        <RailBtn title="Show panel" onClick={() => setRightPanelOpen(true)}>
          <PanelRightOpen className="h-4 w-4" />
        </RailBtn>
        {TABS.map(({ id, label, icon: Icon }) => (
          <RailBtn
            key={id}
            title={label}
            active={rightPanelTab === id}
            badge={id === 'diff' ? patchCount || undefined : undefined}
            onClick={() => {
              setRightPanelTab(id)
              setRightPanelOpen(true)
            }}
          >
            <Icon className="h-4 w-4" />
          </RailBtn>
        ))}
      </div>
    )
  }

  return (
    <aside
      className="ide-panel-explorer ide-right-rail relative shrink-0 flex flex-col min-h-0 border-l"
      style={{ width: rightPanelWidth }}
    >
      <ResizeHandle
        axis="vertical"
        getValue={() => useDesktopStore.getState().rightPanelWidth}
        onChange={setRightPanelWidth}
        className="absolute left-0 top-0 bottom-0 z-20"
        title="Resize explorer"
      />

      <header className="shrink-0 flex items-center h-5 border-b border-bl-border/15 relative">
        <div className="flex items-center min-w-0 overflow-x-auto ide-tab-strip flex-1">
          {TABS.map(({ id, label, short, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setRightPanelTab(id)}
              title={label}
              className={cn(
                'ide-tab flex items-center gap-0.5 px-1.5 h-5 text-[9px] font-medium shrink-0',
                rightPanelTab === id && 'ide-tab-active'
              )}
            >
              <Icon className="h-3 w-3 opacity-80" />
              <span className="hidden lg:inline">{label}</span>
              <span className="lg:hidden">{short ?? label.slice(0, 4)}</span>
              {id === 'diff' && patchCount > 0 && (
                <span className="min-w-[12px] h-3 px-0.5 rounded-full bg-violet-500 text-[8px] text-white font-semibold leading-none flex items-center justify-center">
                  {patchCount > 9 ? '9+' : patchCount}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          title="Collapse panel"
          onClick={() => setRightPanelOpen(false)}
          className="p-1.5 mr-1 text-bl-muted hover:text-bl-text rounded-md hover:bg-bl-surface-2"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-hidden">
        {rightPanelTab === 'explorer' && (
          <FileExplorer
            projectId={projectId}
            highlightPaths={highlightPaths}
            onAskAboutFile={onAskAboutFile}
            onRescan={onRescan}
          />
        )}
        {rightPanelTab === 'diff' && (
          <PatchDiffPanel
            patches={patches}
            selectedId={selectedPatchId}
            onSelect={onSelectPatch}
            navigationOnly
          />
        )}
      </div>
    </aside>
  )
}

function RailBtn({
  children,
  title,
  onClick,
  active,
  badge,
}: {
  children: ReactNode
  title: string
  onClick: () => void
  active?: boolean
  badge?: number
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'relative flex h-8 w-8 items-center justify-center rounded-md transition-colors',
        active ? 'bg-bl-accent/20 text-bl-accent' : 'text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text'
      )}
    >
      {children}
      {badge != null && badge > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-3.5 px-0.5 rounded-full bg-bl-accent text-[9px] text-white font-bold flex items-center justify-center">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  )
}

/** @deprecated Use RightExplorer */
export const RightSidePanel = RightExplorer
