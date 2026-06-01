import { useState } from 'react'
import { DiffEditor } from '@monaco-editor/react'
import { useAppStore } from '@/store/useAppStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useToastStore } from '@/store/useToastStore'
import { generateInlineEdit } from '@/lib/agent/inline-edit'
import { languageForPath } from '@/lib/ide/monaco-lang'
import { Button } from '@/components/ui/Button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'

interface InlineEditPanelProps {
  projectId: string
  filePath: string
  instruction: string
  onClose: () => void
}

export function InlineEditPanel({
  projectId,
  filePath,
  instruction,
  onClose,
}: InlineEditPanelProps) {
  const [busy, setBusy] = useState(false)
  const [proposed, setProposed] = useState<string | null>(null)
  const settings = useAppStore((s) => s.settings)
  const projects = useAppStore((s) => s.projects)
  const tab = useEditorStore((s) => s.tabs.find((t) => t.path === filePath))
  const applyProposed = useEditorStore((s) => s.applyProposedContent)
  const toast = useToastStore((s) => s.push)

  const project = projects.find((p) => p.id === projectId)

  async function runEdit() {
    if (!tab || !project || !instruction.trim()) return
    setBusy(true)
    try {
      const result = await generateInlineEdit(
        settings,
        project,
        filePath,
        tab.content,
        instruction.trim()
      )
      setProposed(result.proposedContent)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'AI edit failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  function accept() {
    if (!proposed) return
    applyProposed(filePath, proposed)
    toast('Changes applied to editor — review and Save', 'success')
    setProposed(null)
    onClose()
  }

  function reject() {
    setProposed(null)
  }

  if (!tab) return null

  return (
    <div className="space-y-2">
      <Button size="sm" type="button" onClick={() => void runEdit()} disabled={busy || !instruction.trim()}>
        {busy ? <LoadingSpinner /> : null}
        Generate diff
      </Button>
      {proposed != null && (
        <div className="space-y-2">
          <p className="text-xs text-bl-muted">Review AI changes — nothing is saved until you accept and ⌘S</p>
          <div className="h-48 border border-bl-border rounded-lg overflow-hidden">
            <DiffEditor
              height="100%"
              language={languageForPath(filePath)}
              original={tab.content}
              modified={proposed}
              theme="vs-dark"
              options={{ readOnly: true, renderSideBySide: true, minimap: { enabled: false } }}
            />
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="button" onClick={accept}>
              Accept
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={reject}>
              Reject
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
