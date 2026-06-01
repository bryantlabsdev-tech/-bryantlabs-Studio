import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import type { editor } from 'monaco-editor'
import { useEditorStore } from '@/store/useEditorStore'
import {
  useInlineAiStore,
  getInlineAiAnchor,
} from '@/store/useInlineAiStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import type { InlineAiMode } from '@/lib/agent/inline-selection-edit'
import {
  buildInlineDiffDecorations,
  INLINE_AI_MONACO_STYLES,
} from '@/lib/ide/inline-monaco-diff'
import { anchorEqual } from '@/lib/utils/shallow'
import {
  registerSemanticProviders,
  registerSemanticEditorActions,
} from '@/lib/semantic/monaco-bridge'
import {
  bindInlineCompletionEditor,
  cancelActiveInlineCompletion,
} from '@/lib/ide/inline-completion-provider'
import { INLINE_COMPLETION_MONACO_STYLES } from '@/lib/ide/inline-completion-styles'
import { useInlineCompletionStore } from '@/store/useInlineCompletionStore'
import { useRenderLoopGuard } from '@/hooks/useRenderLoopGuard'
import { cn } from '@/lib/utils'

const InlineAiWidget = lazy(() =>
  import('@/components/ide/InlineAiWidget').then((m) => ({ default: m.InlineAiWidget }))
)
const InlineAiToolbar = lazy(() =>
  import('@/components/ide/InlineAiToolbar').then((m) => ({ default: m.InlineAiToolbar }))
)

interface MonacoInlineAiLayerProps {
  path: string
  projectId: string | null
  className?: string
  readOnly?: boolean
}

const SELECTION_DEBOUNCE_MS = 180

export function MonacoInlineAiLayer({
  path,
  projectId,
  className,
  readOnly,
}: MonacoInlineAiLayerProps) {
  useRenderLoopGuard(`MonacoInlineAiLayer:${path}`)

  const tab = useEditorStore((s) => s.tabs.find((t) => t.path === path))
  const updateContent = useEditorStore((s) => s.updateContent)
  const updateCursor = useEditorStore((s) => s.updateCursor)
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const decorationIdsRef = useRef<string[]>([])
  const shimmerIdsRef = useRef<string[]>([])
  const disposablesRef = useRef<monaco.IDisposable[]>([])
  const inlineCompletionStatus = useInlineCompletionStore((s) => s.status)
  const inlineCompletionFile = useInlineCompletionStore((s) => s.activeFilePath)
  const selectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [toolbarAnchor, setToolbarAnchor] = useState<{ top: number; left: number } | null>(
    null
  )

  const phase = useInlineAiStore((s) => s.phase)
  const isOpen = useInlineAiStore((s) => s.isOpen)
  const streamText = useInlineAiStore((s) => s.streamText)
  const selectionText = useInlineAiStore((s) => s.selectionText)
  const inlineRange = useInlineAiStore((s) => s.range)
  const inlineFilePath = useInlineAiStore((s) => s.filePath)
  const toolbarVisible = useInlineAiStore((s) => s.toolbarVisible)
  const openFromEditor = useInlineAiStore((s) => s.openFromEditor)
  const closeInline = useInlineAiStore((s) => s.close)
  const setActiveEditor = useInlineAiStore((s) => s.setActiveEditor)
  const setToolbarVisible = useInlineAiStore((s) => s.setToolbarVisible)
  const setAnchorIfChanged = useInlineAiStore((s) => s.setAnchorIfChanged)
  const pendingInlineMode = useInlineAiStore((s) => s.pendingInlineMode)
  const clearPendingInlineMode = useInlineAiStore((s) => s.clearPendingInlineMode)
  const revealAt = useEditorStore((s) => s.revealAt)
  const clearReveal = useEditorStore((s) => s.clearReveal)

  const applyDecorations = useCallback(() => {
    const ed = editorRef.current
    const model = ed?.getModel()
    if (!ed || !model || inlineFilePath !== path || !inlineRange) {
      decorationIdsRef.current = ed?.deltaDecorations(decorationIdsRef.current, []) ?? []
      return
    }

    if (isOpen && (phase === 'streaming' || phase === 'preview')) {
      const proposed =
        useInlineAiStore.getState().proposedReplacement ?? streamText
      const decs = buildInlineDiffDecorations(
        inlineRange,
        selectionText,
        proposed,
        phase === 'streaming' ? 'streaming' : 'preview'
      )
      decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, decs)
    } else {
      decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, [])
    }
  }, [isOpen, phase, inlineRange, inlineFilePath, path, streamText, selectionText])

  useEffect(() => {
    applyDecorations()
  }, [applyDecorations])

  useEffect(() => {
    if (isOpen) {
      cancelActiveInlineCompletion()
      useInlineCompletionStore.getState().setStatus('idle', path)
    }
  }, [isOpen, path])

  useEffect(() => {
    const ed = editorRef.current
    if (!ed || inlineCompletionFile !== path) {
      shimmerIdsRef.current = ed?.deltaDecorations(shimmerIdsRef.current, []) ?? []
      return
    }
    const loading = inlineCompletionStatus === 'loading'
    if (!loading) {
      shimmerIdsRef.current = ed.deltaDecorations(shimmerIdsRef.current, [])
      return
    }
    const pos = ed.getPosition()
    if (!pos) return
    shimmerIdsRef.current = ed.deltaDecorations(shimmerIdsRef.current, [
      {
        range: new monaco.Range(pos.lineNumber, 1, pos.lineNumber, 1),
        options: {
          isWholeLine: true,
          className: 'bl-inline-completion-shimmer',
        },
      },
    ])
  }, [inlineCompletionStatus, inlineCompletionFile, path])

  useEffect(() => {
    if (projectId) registerSemanticProviders(projectId)
  }, [projectId])

  const modelPath = projectId ? `semantic://${projectId}/${path}` : path

  const disposeListeners = useCallback(() => {
    for (const d of disposablesRef.current) d.dispose()
    disposablesRef.current = []
    if (selectionTimerRef.current) clearTimeout(selectionTimerRef.current)
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
  }, [])

  const registerActions = useCallback(
    (ed: editor.IStandaloneCodeEditor) => {
      const bind = (id: string, label: string, mode: InlineAiMode, keys?: number) => {
        ed.addAction({
          id,
          label,
          keybindings: keys ? [keys] : undefined,
          precondition: 'editorHasSelection',
          contextMenuGroupId: 'inline-ai',
          contextMenuOrder: mode === 'edit' ? 1 : 10,
          run: () => openFromEditor(ed, mode, projectId),
        })
      }

      bind(
        'inline-ai-edit',
        'Edit with AI',
        'edit',
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI
      )
      bind('inline-ai-explain', 'Explain selection', 'explain')
      bind('inline-ai-refactor', 'Refactor selection', 'refactor')
      bind('inline-ai-optimize', 'Optimize selection', 'optimize')
      bind('inline-ai-fix', 'Fix bug in selection', 'fix')
      bind('inline-ai-docs', 'Add comments', 'docs')
      bind('inline-ai-tests', 'Generate tests', 'tests')
    },
    [openFromEditor, projectId]
  )

  const onMount: OnMount = useCallback(
    (ed) => {
      editorRef.current = ed
      setActiveEditor(ed)
      disposeListeners()
      registerActions(ed)
      if (projectId) {
        registerSemanticEditorActions(ed, projectId, path)
      }

      if (!readOnly) {
        disposablesRef.current.push(
          bindInlineCompletionEditor(ed, { projectId, filePath: path, readOnly })
        )
      }

      ed.updateOptions({
        minimap: { enabled: true, scale: 0.85 },
        fontSize: 13,
        lineHeight: 20,
        fontFamily: 'Menlo, Monaco, "Cascadia Code", "Courier New", monospace',
        wordWrap: 'off',
        scrollBeyondLastLine: false,
        padding: { top: 8, bottom: 8 },
        renderLineHighlight: 'line',
        bracketPairColorization: { enabled: true },
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        automaticLayout: true,
        contextmenu: true,
      })

      const t = useEditorStore.getState().tabs.find((x) => x.path === path)
      if (t?.cursorLine != null && t.cursorColumn != null) {
        ed.setPosition({ lineNumber: t.cursorLine, column: t.cursorColumn })
        ed.revealLineInCenter(t.cursorLine)
      }

      disposablesRef.current.push(
        ed.onDidChangeCursorPosition((e) => {
          updateCursor(path, e.position.lineNumber, e.position.column)
        })
      )

      disposablesRef.current.push(
        ed.onDidChangeCursorSelection(() => {
          if (selectionTimerRef.current) clearTimeout(selectionTimerRef.current)
          selectionTimerRef.current = setTimeout(() => {
            const sel = ed.getSelection()
            const model = ed.getModel()
            if (!sel || !model || sel.isEmpty() || useInlineAiStore.getState().isOpen) {
              setToolbarVisible(false)
              setToolbarAnchor(null)
              return
            }
            const range = {
              startLineNumber: sel.startLineNumber,
              startColumn: sel.startColumn,
              endLineNumber: sel.endLineNumber,
              endColumn: sel.endColumn,
            }
            const next = getInlineAiAnchor(ed, range, 'start')
            setToolbarAnchor((prev) => (anchorEqual(prev, next) ? prev : next))
            setToolbarVisible(true)
          }, SELECTION_DEBOUNCE_MS)
        })
      )

      disposablesRef.current.push(
        ed.onDidBlurEditorText(() => {
          if (!useInlineAiStore.getState().isOpen) {
            setTimeout(() => {
              if (!useInlineAiStore.getState().isOpen) setToolbarVisible(false)
            }, 200)
          }
        })
      )

      disposablesRef.current.push(
        ed.onDidScrollChange(() => {
          const state = useInlineAiStore.getState()
          if (!state.isOpen || !state.range || state.filePath !== path) return
          if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
          scrollTimerRef.current = setTimeout(() => {
            const next = getInlineAiAnchor(ed, state.range!, 'end')
            setAnchorIfChanged(next)
          }, 50)
        })
      )

      const pending = useWorkspaceStore.getState().pendingDiagnosticFix
      if (
        pending &&
        pending.filePath === path &&
        pending.projectId === projectId &&
        pending.instruction
      ) {
        const model = ed.getModel()
        if (model) {
          const line = Math.min(Math.max(pending.line ?? 1, 1), model.getLineCount())
          const maxCol = model.getLineMaxColumn(line)
          ed.setSelection(new monaco.Selection(line, 1, line, maxCol))
          openFromEditor(ed, 'fix', projectId)
          useInlineAiStore.getState().setInstruction(pending.instruction)
          useWorkspaceStore.getState().setPendingDiagnosticFix(null)
        }
      }
    },
    [
      path,
      projectId,
      updateCursor,
      registerActions,
      openFromEditor,
      setActiveEditor,
      setToolbarVisible,
      setAnchorIfChanged,
      disposeListeners,
      readOnly,
    ]
  )

  useEffect(() => {
    return () => {
      disposeListeners()
      closeInline()
      setActiveEditor(null)
      decorationIdsRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup only on unmount (path changes remount via key)
  }, [])

  useEffect(() => {
    const ed = editorRef.current
    if (!ed || !pendingInlineMode) return
    openFromEditor(ed, pendingInlineMode, projectId)
    clearPendingInlineMode()
  }, [pendingInlineMode, projectId, openFromEditor, clearPendingInlineMode])

  useEffect(() => {
    const ed = editorRef.current
    if (!ed || !revealAt) return
    ed.setPosition({ lineNumber: revealAt.line, column: revealAt.column })
    ed.revealLineInCenter(revealAt.line)
    clearReveal()
  }, [revealAt, clearReveal])

  if (!tab) return null

  const showToolbar = toolbarVisible && !isOpen && !readOnly && toolbarAnchor

  return (
    <div className={cn('relative h-full min-h-0', className)}>
      <style>
        {INLINE_AI_MONACO_STYLES}
        {INLINE_COMPLETION_MONACO_STYLES}
      </style>
      <Editor
        path={modelPath}
        height="100%"
        language={tab.language}
        value={tab.content}
        theme="vs-dark"
        onMount={onMount}
        onChange={(v) => updateContent(path, v ?? '')}
        options={{
          readOnly: !!readOnly,
          tabSize: 2,
          insertSpaces: true,
          detectIndentation: true,
          formatOnPaste: true,
          scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        }}
        loading={
          <div className="flex h-full items-center justify-center text-xs text-bl-muted">
            Loading editor…
          </div>
        }
      />
      {showToolbar && (
        <Suspense fallback={null}>
          <InlineAiToolbar
            anchor={toolbarAnchor}
            onAction={(mode) => {
              const ed = editorRef.current
              if (ed) openFromEditor(ed, mode, projectId)
            }}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <InlineAiWidget editorRef={editorRef} />
      </Suspense>
    </div>
  )
}
