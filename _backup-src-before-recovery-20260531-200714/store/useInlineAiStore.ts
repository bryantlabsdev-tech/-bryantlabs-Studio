import { create } from 'zustand'
import type { editor } from 'monaco-editor'
import type { InlineAiMode } from '@/lib/agent/inline-selection-edit'
import { getDefaultInstruction } from '@/lib/agent/inline-selection-edit'
import { streamSelectionEdit } from '@/lib/agent/inline-selection-edit'
import type { SelectionRange } from '@/lib/ide/selection-range'
import { getTextInRange, toMonacoRange } from '@/lib/ide/selection-range'
import { computeInlineApply } from '@/lib/ide/inline-apply'
import { useEditorStore } from '@/store/useEditorStore'
import { useAppStore } from '@/store/useAppStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { anchorEqual } from '@/lib/utils/shallow'

export type InlineAiPhase = 'prompt' | 'streaming' | 'preview' | 'explain' | 'error'

interface InlineAiState {
  isOpen: boolean
  phase: InlineAiPhase
  mode: InlineAiMode
  projectId: string | null
  filePath: string | null
  range: SelectionRange | null
  selectionText: string
  snapshotContent: string | null
  snapshotSelection: string | null
  instruction: string
  streamText: string
  proposedReplacement: string | null
  error: string | null
  anchor: { top: number; left: number } | null
  abortController: AbortController | null
  activeEditor: editor.IStandaloneCodeEditor | null
  toolbarVisible: boolean
  scrollSnapshot: { top: number; left: number } | null
  cursorSnapshot: { lineNumber: number; column: number } | null

  setActiveEditor: (ed: editor.IStandaloneCodeEditor | null) => void
  setToolbarVisible: (v: boolean) => void
  setAnchorIfChanged: (anchor: { top: number; left: number } | null) => void
  openFromEditor: (
    ed: editor.IStandaloneCodeEditor,
    mode: InlineAiMode,
    projectId: string | null
  ) => void
  close: () => void
  setInstruction: (v: string) => void
  submit: () => Promise<void>
  cancelStream: () => void
  accept: (ed: editor.IStandaloneCodeEditor) => Promise<boolean>
  reject: () => void
  tryAgain: () => void
  pendingInlineMode: InlineAiMode | null
  triggerInlineMode: (mode: InlineAiMode) => void
  clearPendingInlineMode: () => void
}

function getSelectionRange(ed: editor.IStandaloneCodeEditor): SelectionRange | null {
  const sel = ed.getSelection()
  const model = ed.getModel()
  if (!sel || !model || sel.isEmpty()) return null
  return {
    startLineNumber: sel.startLineNumber,
    startColumn: sel.startColumn,
    endLineNumber: sel.endLineNumber,
    endColumn: sel.endColumn,
  }
}

export function getInlineAiAnchor(
  ed: editor.IStandaloneCodeEditor,
  range: SelectionRange,
  placement: 'start' | 'end' = 'end'
) {
  const pos = ed.getScrolledVisiblePosition({
    lineNumber: placement === 'start' ? range.startLineNumber : range.endLineNumber,
    column: placement === 'start' ? range.startColumn : range.endColumn,
  })
  const dom = ed.getDomNode()
  if (!pos || !dom) return { top: 120, left: 120 }
  const rect = dom.getBoundingClientRect()
  return {
    top: Math.min(
      rect.top + pos.top + (placement === 'end' ? 20 : -8),
      window.innerHeight - 280
    ),
    left: Math.min(Math.max(rect.left + pos.left, 16), window.innerWidth - 440),
  }
}

export const useInlineAiStore = create<InlineAiState>((set, get) => ({
  isOpen: false,
  phase: 'prompt',
  mode: 'edit',
  projectId: null,
  filePath: null,
  range: null,
  selectionText: '',
  snapshotContent: null,
  snapshotSelection: null,
  instruction: '',
  streamText: '',
  proposedReplacement: null,
  error: null,
  anchor: null,
  abortController: null,
  activeEditor: null,
  toolbarVisible: false,
  scrollSnapshot: null,
  cursorSnapshot: null,
  pendingInlineMode: null,

  setActiveEditor: (ed) => {
    if (get().activeEditor === ed) return
    set({ activeEditor: ed })
  },
  setToolbarVisible: (v) => {
    if (get().toolbarVisible === v) return
    set({ toolbarVisible: v })
  },

  setAnchorIfChanged: (anchor) => {
    if (anchorEqual(get().anchor, anchor)) return
    set({ anchor })
  },

  triggerInlineMode: (mode) => {
    useDesktopStore.getState().setCenterTab('editor')
    set({ pendingInlineMode: mode })
  },

  clearPendingInlineMode: () => {
    if (get().pendingInlineMode === null) return
    set({ pendingInlineMode: null })
  },

  openFromEditor: (ed, mode, projectId) => {
    const range = getSelectionRange(ed)
    const model = ed.getModel()
    const filePath = useEditorStore.getState().activePath
    const pos = ed.getPosition()

    set({ activeEditor: ed, toolbarVisible: false })

    if (!range || !model || !filePath) {
      set({
        isOpen: true,
        phase: 'error',
        error: 'Select code first, then press ⌘I or use the inline toolbar.',
        anchor: { top: window.innerHeight / 2 - 80, left: window.innerWidth / 2 - 180 },
        mode,
        projectId,
      })
      return
    }

    const selectionText = model.getValueInRange(toMonacoRange(range))
    const anchor = getInlineAiAnchor(ed, range, 'end')

    get().abortController?.abort()
    set({
      isOpen: true,
      phase: 'prompt',
      mode,
      projectId,
      filePath,
      range,
      selectionText,
      snapshotContent: null,
      snapshotSelection: null,
      instruction: getDefaultInstruction(mode),
      streamText: '',
      proposedReplacement: null,
      error: null,
      anchor,
      abortController: null,
      scrollSnapshot: { top: ed.getScrollTop(), left: ed.getScrollLeft() },
      cursorSnapshot: pos
        ? { lineNumber: pos.lineNumber, column: pos.column }
        : { lineNumber: range.startLineNumber, column: range.startColumn },
    })

    if (mode === 'explain') {
      void get().submit()
    }
  },

  close: () => {
    get().abortController?.abort()
    const ed = get().activeEditor
    const scroll = get().scrollSnapshot
    if (ed && scroll) {
      ed.setScrollTop(scroll.top)
      ed.setScrollLeft(scroll.left)
    }
    set({
      isOpen: false,
      phase: 'prompt',
      streamText: '',
      proposedReplacement: null,
      error: null,
      abortController: null,
      toolbarVisible: false,
    })
  },

  setInstruction: (v) => set({ instruction: v }),

  cancelStream: () => {
    get().abortController?.abort()
    set({ phase: 'prompt', abortController: null })
  },

  submit: async () => {
    const { projectId, filePath, range, instruction, mode, selectionText } = get()
    if (!projectId || !filePath || !range) return

    const tab = useEditorStore.getState().tabs.find((t) => t.path === filePath)
    const project = useAppStore.getState().projects.find((p) => p.id === projectId)
    const settings = useAppStore.getState().settings
    if (!tab || !project) {
      set({ phase: 'error', error: 'No project or file open' })
      return
    }

    get().abortController?.abort()
    const ac = new AbortController()
    set({
      phase: 'streaming',
      streamText: '',
      proposedReplacement: null,
      error: null,
      snapshotContent: tab.content,
      snapshotSelection: selectionText,
      abortController: ac,
    })

    useWorkspaceStore.getState().recordAction({
      type: 'inline-prompt',
      status: 'pending',
      filePath,
      summary: `Inline ${mode}: ${filePath.split('/').pop()}`,
      prompt: instruction.trim(),
    })

    try {
      const result = await streamSelectionEdit(
        settings,
        project,
        filePath,
        tab.content,
        range,
        instruction.trim(),
        mode,
        (text) => set({ streamText: text, proposedReplacement: mode === 'explain' ? null : text }),
        ac.signal
      )

      if (mode === 'explain') {
        set({ phase: 'explain', streamText: result, proposedReplacement: null })
      } else {
        set({
          phase: 'preview',
          proposedReplacement: result,
          streamText: result,
        })
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        set({ phase: 'prompt' })
        return
      }
      set({
        phase: 'error',
        error: e instanceof Error ? e.message : 'AI request failed',
      })
    } finally {
      set({ abortController: null })
    }
  },

  accept: async (ed) => {
    const {
      filePath,
      range,
      proposedReplacement,
      snapshotContent,
      snapshotSelection,
      scrollSnapshot,
      cursorSnapshot,
    } = get()
    const model = ed.getModel()
    if (!model || !filePath || !range || proposedReplacement == null || !snapshotContent) {
      return false
    }

    const current = model.getValue()
    const currentSel = model.getValueInRange(toMonacoRange(range))
    const expected = snapshotSelection ?? getTextInRange(snapshotContent, range)

    if (current !== snapshotContent || currentSel !== expected) {
      set({
        phase: 'error',
        error: 'File changed since the AI edit was generated. Reject and try again.',
      })
      return false
    }

    const applyResult = await computeInlineApply(
      filePath,
      snapshotContent,
      range,
      proposedReplacement
    )

    if (!applyResult.ok) {
      set({
        phase: 'error',
        error:
          applyResult.error ??
          'Edit failed validation. Reject and review as a patch, or retry with a smaller change.',
      })
      return false
    }

    const scrollTop = scrollSnapshot?.top ?? ed.getScrollTop()
    const scrollLeft = scrollSnapshot?.left ?? ed.getScrollLeft()

    ed.executeEdits('inline-ai-accept', [
      {
        range: toMonacoRange(range),
        text: proposedReplacement,
        forceMoveMarkers: true,
      },
    ])

    if (scrollSnapshot) {
      ed.setScrollTop(scrollTop)
      ed.setScrollLeft(scrollLeft)
    }
    if (cursorSnapshot) {
      ed.setPosition(cursorSnapshot)
    }

    const after = model.getValue()
    useEditorStore.getState().updateContent(filePath, after)
    useWorkspaceStore.getState().recordAction({
      type: 'inline-accept',
      status: 'accepted',
      filePath,
      summary: `Accepted inline ${get().mode} (${applyResult.strategy}) on ${filePath.split('/').pop()}`,
      prompt: get().instruction,
      snapshotBefore: snapshotContent,
      snapshotAfter: after,
    })
    get().close()
    return true
  },

  reject: () => {
    const { filePath, instruction, mode } = get()
    if (filePath) {
      useWorkspaceStore.getState().recordAction({
        type: 'inline-reject',
        status: 'rejected',
        filePath,
        summary: `Rejected inline ${mode} on ${filePath.split('/').pop()}`,
        prompt: instruction,
      })
    }
    get().close()
  },

  tryAgain: () => {
    set({ phase: 'prompt', proposedReplacement: null, streamText: '', error: null })
    void get().submit()
  },
}))
