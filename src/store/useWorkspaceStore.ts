import { create } from 'zustand'
import { withDevSetLogger } from '@/lib/zustand/dev-log'
import type { AiActionRecord, TerminalDiagnostic } from '@/types/workspace'
import type { RelatedFileInfo } from '@/lib/workspace/related-files'
import { buildWorkspaceContextBlock } from '@/lib/workspace/context-builder'
import {
  appendDiagnosticsFromLogs,
  resetDiagnosticsCache,
  getLatestError,
} from '@/lib/performance/diagnostics-incremental'
import { diagnosticToPendingFix } from '@/lib/workspace/error-fix-flow'
import { loadWorkspaceData, saveWorkspaceData } from '@/lib/workspace/persist'
import { useAppStore } from '@/store/useAppStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { generateId } from '@/lib/utils'
import { relatedFilesEqual } from '@/lib/zustand/guards'

export interface PendingDiagnosticFix {
  projectId: string | null
  filePath?: string
  instruction: string
  line?: number
}

function pendingFixEqual(
  a: PendingDiagnosticFix | null,
  b: PendingDiagnosticFix | null
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.projectId === b.projectId &&
    a.filePath === b.filePath &&
    a.line === b.line &&
    a.instruction === b.instruction
  )
}

interface WorkspaceState {
  projectId: string | null
  contextMarkdown: string
  relatedFiles: RelatedFileInfo[]
  diagnostics: TerminalDiagnostic[]
  memoryNotes: string[]
  actions: AiActionRecord[]
  recentEdits: { path: string; ts: number }[]
  building: boolean
  lastBuiltAt: number
  pendingDiagnosticFix: PendingDiagnosticFix | null

  hydrate: (projectId: string) => void
  setPendingDiagnosticFix: (fix: PendingDiagnosticFix | null) => void
  consumePendingDiagnosticFix: () => PendingDiagnosticFix | null
  refreshContext: (userQuery?: string) => Promise<void>
  syncDiagnosticsFromLogs: () => void
  fixLatestError: () => PendingDiagnosticFix | null
  recordAction: (action: Omit<AiActionRecord, 'id' | 'ts'>) => void
  recordEdit: (path: string) => void
  addMemoryNote: (note: string) => void
  removeMemoryNote: (index: number) => void
  undoLastAcceptedEdit: () => { ok: boolean; message: string }
  getLastUndoableAction: () => AiActionRecord | null
}

export const useWorkspaceStore = create<WorkspaceState>(
  withDevSetLogger('useWorkspaceStore', (set, get) => ({
  projectId: null,
  contextMarkdown: '',
  relatedFiles: [],
  diagnostics: [],
  memoryNotes: [],
  actions: [],
  recentEdits: [],
  building: false,
  lastBuiltAt: 0,
  pendingDiagnosticFix: null,

  setPendingDiagnosticFix: (fix) => {
    if (pendingFixEqual(get().pendingDiagnosticFix, fix)) return
    set({ pendingDiagnosticFix: fix })
  },

  consumePendingDiagnosticFix: () => {
    const fix = get().pendingDiagnosticFix
    if (!fix) return null
    set({ pendingDiagnosticFix: null })
    return fix
  },

  hydrate: (projectId) => {
    const prev = get().projectId
    if (prev === projectId) return

    resetDiagnosticsCache()
    const data = loadWorkspaceData(projectId)
    set({
      projectId,
      memoryNotes: data.memoryNotes,
      actions: data.actions,
      recentEdits: data.recentEdits,
    })
    void get().refreshContext()
  },

  refreshContext: async (userQuery) => {
    const projectId = get().projectId
    if (!projectId) return

    const project = useAppStore.getState().projects.find((p) => p.id === projectId)
    if (!project) return

    if (!get().building) set({ building: true })
    try {
      const editor = useEditorStore.getState()
      const desktop = useDesktopStore.getState()
      const sel = editor.getActiveTab()
      const selectionPreview = sel
        ? editor.tabs.find((t) => t.path === sel.path)?.content.slice(0, 200)
        : undefined

      get().syncDiagnosticsFromLogs()

      const { markdown, relatedFiles } = await buildWorkspaceContextBlock({
        project,
        activeFile: editor.activePath,
        openTabs: editor.tabs.map((t) => t.path),
        selectionPreview,
        previewUrl: desktop.previewUrl,
        devServerStatus: desktop.devServerStatus,
        diagnostics: get().diagnostics,
        recentEdits: get().recentEdits,
        recentActions: get().actions.slice(-8).map((a) => ({
          summary: a.summary,
          ts: a.ts,
          status: a.status,
        })),
        workspaceMemoryNotes: get().memoryNotes,
        userQuery,
      })

      const prev = get()
      const unchanged =
        prev.contextMarkdown === markdown &&
        relatedFilesEqual(prev.relatedFiles, relatedFiles)

      if (unchanged) {
        if (prev.building) set({ building: false })
        return
      }

      set({
        contextMarkdown: markdown,
        relatedFiles,
        building: false,
        lastBuiltAt: Date.now(),
      })
    } catch {
      if (get().building) set({ building: false })
    }
  },

  syncDiagnosticsFromLogs: () => {
    // Recompute diagnostics from current dev-server logs each time.
    // This avoids stale compiler errors lingering in the incremental cache
    // after a file edit successfully fixes the underlying issue.
    resetDiagnosticsCache()
    const logs = useDesktopStore.getState().devServerLogs
    const parsed = appendDiagnosticsFromLogs(logs, 'dev-server')
    const prev = get().diagnostics
    if (
      prev.length === parsed.length &&
      prev.every((d, i) => d.id === parsed[i]?.id)
    ) {
      return
    }
    set({ diagnostics: parsed })
  },

  fixLatestError: () => {
    get().syncDiagnosticsFromLogs()
    const latest = getLatestError()
    if (!latest) return null
    const projectId = get().projectId
    const fix = diagnosticToPendingFix(projectId, latest)
    if (pendingFixEqual(get().pendingDiagnosticFix, fix)) return get().pendingDiagnosticFix
    set({ pendingDiagnosticFix: fix })
    return fix
  },

  recordAction: (partial) => {
    const projectId = get().projectId
    if (!projectId) return
    const action: AiActionRecord = {
      id: generateId(),
      ts: Date.now(),
      ...partial,
    }
    set((s) => {
      const actions = [...s.actions, action].slice(-80)
      saveWorkspaceData(projectId, {
        memoryNotes: s.memoryNotes,
        actions,
        recentEdits: s.recentEdits,
      })
      return { actions }
    })
    void get().refreshContext()
  },

  recordEdit: (path) => {
    const projectId = get().projectId
    if (!projectId) return
    set((s) => {
      const recentEdits = [
        ...s.recentEdits.filter((e) => e.path !== path),
        { path, ts: Date.now() },
      ].slice(-20)
      saveWorkspaceData(projectId, {
        memoryNotes: s.memoryNotes,
        actions: s.actions,
        recentEdits,
      })
      return { recentEdits }
    })
  },

  addMemoryNote: (note) => {
    const trimmed = note.trim()
    if (!trimmed) return
    const projectId = get().projectId
    if (!projectId) return
    set((s) => {
      if (s.memoryNotes.includes(trimmed)) return s
      const memoryNotes = [...s.memoryNotes, trimmed].slice(-40)
      saveWorkspaceData(projectId, {
        memoryNotes,
        actions: s.actions,
        recentEdits: s.recentEdits,
      })
      return { memoryNotes }
    })
    void get().refreshContext()
  },

  removeMemoryNote: (index) => {
    const projectId = get().projectId
    if (!projectId) return
    set((s) => {
      const memoryNotes = s.memoryNotes.filter((_, i) => i !== index)
      saveWorkspaceData(projectId, {
        memoryNotes,
        actions: s.actions,
        recentEdits: s.recentEdits,
      })
      return { memoryNotes }
    })
    void get().refreshContext()
  },

  getLastUndoableAction: () => {
    const actions = get().actions
    for (let i = actions.length - 1; i >= 0; i--) {
      const a = actions[i]
      if (a.status === 'accepted' && a.snapshotBefore && a.filePath) {
        return a
      }
    }
    return null
  },

  undoLastAcceptedEdit: () => {
    const action = get().getLastUndoableAction()
    if (!action?.filePath || action.snapshotBefore == null) {
      return { ok: false, message: 'No undoable AI edit found' }
    }
    useEditorStore.getState().applyProposedContent(action.filePath, action.snapshotBefore)
    get().recordAction({
      type: 'inline-accept',
      status: 'accepted',
      filePath: action.filePath,
      summary: `Undo: restored ${action.filePath}`,
    })
    return { ok: true, message: `Restored ${action.filePath}` }
  },
}))
)
