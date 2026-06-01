import { useCallback, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useEditorStore } from '@/store/useEditorStore'
import { cn } from '@/lib/utils'

interface MonacoCodeEditorProps {
  path: string
  className?: string
  readOnly?: boolean
}

export function MonacoCodeEditor({ path, className, readOnly }: MonacoCodeEditorProps) {
  const tab = useEditorStore((s) => s.tabs.find((t) => t.path === path))
  const updateContent = useEditorStore((s) => s.updateContent)
  const updateCursor = useEditorStore((s) => s.updateCursor)
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)

  const onMount: OnMount = useCallback(
    (ed) => {
      editorRef.current = ed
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
      })

      const t = useEditorStore.getState().tabs.find((x) => x.path === path)
      if (t?.cursorLine != null && t.cursorColumn != null) {
        ed.setPosition({ lineNumber: t.cursorLine, column: t.cursorColumn })
        ed.revealLineInCenter(t.cursorLine)
      }

      ed.onDidChangeCursorPosition((e) => {
        updateCursor(path, e.position.lineNumber, e.position.column)
      })
    },
    [path, updateCursor]
  )

  if (!tab) return null

  return (
    <div className={cn('h-full min-h-0', className)}>
      <Editor
        path={path}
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
          scrollbar: {
            verticalScrollbarSize: 8,
            horizontalScrollbarSize: 8,
          },
        }}
        loading={
          <div className="flex h-full items-center justify-center text-xs text-bl-muted">
            Loading editor…
          </div>
        }
      />
    </div>
  )
}
