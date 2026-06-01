import { lazy, Suspense, useState } from 'react'
import { Save, FileCode2, Wand2, Loader2, FolderOpen, Plus } from 'lucide-react'
import { EditorTabBar } from '@/components/ide/EditorTabBar'
import { EditorBreadcrumbs } from '@/components/ide/EditorBreadcrumbs'
import { InlineCompletionStatus } from '@/components/ide/InlineCompletionStatus'
import { InlineEditPanel } from '@/components/ide/InlineEditPanel'
import { useEditorStore } from '@/store/useEditorStore'
import { useToastStore } from '@/store/useToastStore'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import { isElectronDesktop } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/store/useDesktopStore'
import { newProjectAction, openFolderAction } from '@/lib/ide/file-actions'

const MonacoInlineAiLayer = lazy(() =>
  import('@/components/ide/MonacoInlineAiLayer').then((m) => ({ default: m.MonacoInlineAiLayer }))
)

interface EditorWorkspaceProps {
  projectId: string | null
}

export function EditorWorkspace({ projectId }: EditorWorkspaceProps) {
  const activePath = useEditorStore((s) => s.activePath)
  const loading = useEditorStore((s) => s.loading)
  const saveActive = useEditorStore((s) => s.saveActive)
  const saveAll = useEditorStore((s) => s.saveAll)
  const isDirty = useEditorStore((s) => s.isDirty)
  const hasDirtyTabs = useEditorStore((s) => s.hasDirtyTabs)
  const toast = useToastStore((s) => s.push)
  const repoPath = useDesktopStore((s) => s.repoPath)
  const activeTab = useEditorStore((s) =>
    s.activePath ? (s.tabs.find((t) => t.path === s.activePath) ?? null) : null
  )
  const [inlineOpen, setInlineOpen] = useState(false)
  const [instruction, setInstruction] = useState('')
  const canSave = isElectronDesktop() && !!projectId && !activeTab?.readOnly

  async function handleSave() {
    if (!projectId || !activePath) return
    try {
      await saveActive(projectId)
      toast('File saved', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Save failed', 'error')
    }
  }

  async function handleSaveAll() {
    if (!projectId) return
    try {
      const n = await saveAll(projectId)
      toast(n > 0 ? `Saved ${n} file(s)` : 'All files up to date', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Save failed', 'error')
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0a0b0f]">
      <EditorTabBar />
      <EditorBreadcrumbs projectId={projectId} />

      <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-bl-border/50 bg-bl-surface/30">
        <Button
          size="sm"
          variant="secondary"
          type="button"
          disabled={!activePath || !canSave}
          onClick={() => void handleSave()}
          title="Save (⌘S)"
        >
          <Save className="h-3.5 w-3.5" />
          Save
        </Button>
        {hasDirtyTabs() && canSave && (
          <Button size="sm" variant="ghost" type="button" onClick={() => void handleSaveAll()}>
            Save all
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={!activePath}
          onClick={() => setInlineOpen(!inlineOpen)}
        >
          <Wand2 className="h-3.5 w-3.5" />
          AI edit
        </Button>
        <div className="flex-1" />
        {activePath && <InlineCompletionStatus />}
        {activePath && activeTab?.readOnly && (
          <span className="text-[11px] text-bl-muted">Read-only</span>
        )}
        {activePath && isDirty(activePath) && !activeTab?.readOnly && (
          <span className="text-[11px] text-bl-warning font-medium">Modified</span>
        )}
        {!canSave && activePath && !activeTab?.readOnly && (
          <span className="text-[11px] text-bl-muted">Open desktop app to save</span>
        )}
      </div>

      {inlineOpen && activePath && projectId && (
        <div className="shrink-0 border-b border-bl-border/50 p-3 bg-bl-surface/20 space-y-2">
          <TextArea
            label="AI instruction"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            rows={2}
            placeholder="e.g. add dark mode toggle to this component"
          />
          <InlineEditPanel
            projectId={projectId}
            filePath={activePath}
            instruction={instruction}
            onClose={() => setInlineOpen(false)}
          />
        </div>
      )}

      <div className="flex-1 min-h-0 relative">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-bl-bg/70">
            <Loader2 className="h-6 w-6 animate-spin text-bl-accent" />
          </div>
        )}
        {activePath ? (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-xs text-bl-muted">
                Loading editor…
              </div>
            }
          >
            <MonacoInlineAiLayer
              key={activePath}
              path={activePath}
              projectId={projectId}
              readOnly={!canSave || Boolean(activeTab?.readOnly)}
              className="h-full"
            />
          </Suspense>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <FileCode2 className="h-10 w-10 mx-auto text-bl-accent/50" />
              {!repoPath ? (
                <>
                  <p className="text-sm font-medium text-bl-text">
                    No project open — New Project or Open Folder
                  </p>
                  <p className="text-xs text-bl-muted leading-relaxed">
                    Create a React app from a template or link an existing folder to browse,
                    edit, and run the agent against your code.
                  </p>
                  {isElectronDesktop() && (
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <Button size="sm" type="button" onClick={() => newProjectAction()}>
                        <Plus className="h-3.5 w-3.5" />
                        New Project
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        type="button"
                        onClick={() => void openFolderAction()}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open Folder
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-bl-text">Monaco Editor</p>
                  <p className="text-xs text-bl-muted leading-relaxed">
                    Open a file from the explorer on the right. Edit with syntax highlighting
                    for TypeScript, JSX, JSON, CSS, and Markdown.
                  </p>
                  <p className={cn('text-[11px] text-bl-muted font-mono')}>
                    ⌘K edit selection · ⌘⇧K explain · ⌘S save
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** @deprecated Use EditorWorkspace */
export const FilesWorkspace = EditorWorkspace
