import { useEffect, useRef } from 'react'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useComposerStore } from '@/store/useComposerStore'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import { deriveAwareness } from '@/lib/workspace/agent-awareness'
import { parseTerminalIntelligence } from '@/lib/workspace/terminal-intelligence'
import type { AgentPatch } from '@/types/agent'

const TICK_MS = 450

/** Throttled aggregation of workspace signals into awareness UI state. */
export function useAgentAwareness(
  projectId: string | null | undefined,
  patches: AgentPatch[]
): void {
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const selectionLenRef = useRef(0)

  const activePath = useEditorStore((s) => s.activePath)
  const activeTab = useEditorStore((s) => {
    const p = s.activePath
    return p ? s.tabs.find((t) => t.path === p) : null
  })

  const previewReachable = useDesktopStore((s) => s.previewReachable)
  const devServerStatus = useDesktopStore((s) => s.devServerStatus)
  const devServerSession = useDesktopStore((s) => s.devServerSession)
  const devServerLogsLen = useDesktopStore((s) => s.devServerLogs.length)
  const previewRefreshing = useAwarenessStore((s) => s.previewRefreshing)

  const diagnosticsLen = useWorkspaceStore((s) => s.diagnostics.length)
  const recentEditsLen = useWorkspaceStore((s) => s.recentEdits.length)

  const composerPhase = useComposerStore((s) => s.phase)
  const composerStreaming = useComposerStore((s) => s.isStreaming)
  const fileActivitiesLen = useComposerStore((s) => s.fileActivities.length)
  const timelineRunning = useComposerStore((s) =>
    s.timeline.some((t) => t.status === 'running') ? 1 : 0
  )

  useEffect(() => {
    if (!projectId) return

    const tick = () => {
      const editor = useEditorStore.getState()
      const desktop = useDesktopStore.getState()
      const workspace = useWorkspaceStore.getState()
      const composer = useComposerStore.getState()
      const awareness = useAwarenessStore.getState()

      const tab = editor.activePath
        ? editor.tabs.find((t) => t.path === editor.activePath)
        : null
      const hasSelection =
        selectionLenRef.current > 0 ||
        (tab != null &&
          tab.cursorLine != null &&
          tab.content.length > 0 &&
          false)

      const processAlive =
        desktop.devServerSession?.processAlive ?? desktop.devServerSession?.alive ?? false
      const previewWarming = processAlive && !desktop.previewReachable && !!desktop.previewUrl

      const terminal = parseTerminalIntelligence(desktop.devServerLogs)

      const snapshot = deriveAwareness({
        activeFile: editor.activePath,
        cursorLine: tab?.cursorLine,
        hasSelection,
        previewReachable: desktop.previewReachable,
        previewWarming,
        previewRefreshing: awareness.previewRefreshing,
        devServerStatus: desktop.devServerStatus,
        diagnostics: workspace.diagnostics,
        recentEdits: workspace.recentEdits,
        patches,
        composer,
        terminal,
        lastFixedAt: awareness.lastErrorFixedAt || undefined,
      })

      awareness.setSnapshot(snapshot)
    }

    tick()
    timerRef.current = setInterval(tick, TICK_MS)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [
    projectId,
    patches,
    activePath,
    activeTab?.cursorLine,
    previewReachable,
    devServerStatus,
    devServerSession?.processAlive,
    devServerLogsLen,
    previewRefreshing,
    diagnosticsLen,
    recentEditsLen,
    composerPhase,
    composerStreaming,
    fileActivitiesLen,
    timelineRunning,
  ])
}
