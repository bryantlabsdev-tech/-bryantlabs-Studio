import type { ReactNode } from 'react'
import { AgentCenterTabs } from '@/components/agent/desktop/AgentCenterTabs'
import { EditorWorkspace } from '@/components/ide/EditorWorkspace'
import { useEditorSession } from '@/hooks/useEditorSession'
import { useEditorSaveShortcut } from '@/hooks/useEditorSaveShortcut'
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync'
import { CURSOR_LITE_MODE } from '@/config/cursor-lite'
import { useSymbolIndex } from '@/hooks/useSymbolIndex'
import { PreviewPanel } from '@/components/agent/desktop/PreviewPanel'
import { AgentDesktopSettingsTab } from '@/components/agent/desktop/AgentDesktopSettingsTab'
import { AgentColumn } from '@/components/agent/desktop/AgentColumn'
import { BottomPanel } from '@/components/layout/BottomPanel'
import { RightExplorer } from '@/components/agent/desktop/RightExplorer'
import { WorkspaceLayout, WorkspacePanel } from '@/components/layout/WorkspaceLayout'
import { useDesktopStore } from '@/store/useDesktopStore'
import type { AgentPatch } from '@/types/agent'
import { useRenderLoopGuard } from '@/hooks/useRenderLoopGuard'
import { useTerminalBridge } from '@/hooks/useTerminalBridge'
import { usePanelBoundsSync } from '@/hooks/usePanelBoundsSync'

interface AgentIdeLayoutProps {
  projectId: string | null
  highlightPaths: string[]
  patches: AgentPatch[]
  selectedPatchId: string | null
  onSelectPatch: (id: string) => void
  onAskAboutFile?: (path: string) => void
  onRescan?: () => void | Promise<void>
  agentContent: ReactNode
}

export function AgentIdeLayout({
  projectId,
  highlightPaths,
  patches,
  selectedPatchId,
  onSelectPatch,
  onAskAboutFile,
  onRescan,
  agentContent,
}: AgentIdeLayoutProps) {
  useRenderLoopGuard('AgentIdeLayout')
  useTerminalBridge()
  usePanelBoundsSync()
  const centerTab = useDesktopStore((s) => s.centerTab)

  useEditorSession(projectId)
  useEditorSaveShortcut(projectId, true)
  useWorkspaceSync(projectId)
  useSymbolIndex(CURSOR_LITE_MODE ? null : projectId)

  const workspaceTab = centerTab === 'agent' ? 'editor' : centerTab

  return (
    <WorkspaceLayout className="h-full flex-1 min-h-0">
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <AgentColumn>{agentContent}</AgentColumn>

        <section className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden ide-workspace-center">
          <AgentCenterTabs />
          <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
            <WorkspacePanel className="flex-1 min-h-0">
              {workspaceTab === 'editor' && <EditorWorkspace projectId={projectId} />}
              {workspaceTab === 'preview' && <PreviewPanel projectId={projectId} />}
              {workspaceTab === 'memory' && (
                <div className="flex flex-1 items-center justify-center text-bl-muted text-sm p-4">
                  Memory panel — use the right sidebar when available.
                </div>
              )}
              {workspaceTab === 'settings' && (
                <AgentDesktopSettingsTab projectId={projectId} onRescan={onRescan} />
              )}
            </WorkspacePanel>
            <BottomPanel projectId={projectId} workspaceDock />
          </div>
        </section>

        <RightExplorer
          projectId={projectId}
          highlightPaths={highlightPaths}
          patches={patches}
          selectedPatchId={selectedPatchId}
          onSelectPatch={onSelectPatch}
          onAskAboutFile={onAskAboutFile}
          onRescan={onRescan}
        />
      </div>
    </WorkspaceLayout>
  )
}
