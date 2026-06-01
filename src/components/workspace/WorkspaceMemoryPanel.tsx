import { useState } from 'react'
import { Plus, Trash2, Undo2 } from 'lucide-react'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useAppStore } from '@/store/useAppStore'

export function WorkspaceMemoryPanel() {
  const memoryNotes = useWorkspaceStore((s) => s.memoryNotes)
  const actions = useWorkspaceStore((s) => s.actions)
  const addMemoryNote = useWorkspaceStore((s) => s.addMemoryNote)
  const removeMemoryNote = useWorkspaceStore((s) => s.removeMemoryNote)
  const undoLast = useWorkspaceStore((s) => s.undoLastAcceptedEdit)
  const getUndoable = useWorkspaceStore((s) => s.getLastUndoableAction)
  const [draft, setDraft] = useState('')

  const project = useAppStore((s) =>
    s.activeProjectId ? s.projects.find((p) => p.id === s.activeProjectId) : undefined
  )

  const undoable = getUndoable()

  function handleAdd() {
    if (!draft.trim()) return
    addMemoryNote(draft)
    setDraft('')
  }

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      <div className="shrink-0 p-3 border-b border-bl-border/50 space-y-2">
        <p className="text-[11px] text-bl-muted">
          Project-scoped preferences injected into every AI request.
        </p>
        <div className="flex gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
            placeholder='e.g. "Use Zustand, not Context"'
            className="flex-1 min-w-0 rounded-md border border-bl-border bg-bl-bg px-2 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="shrink-0 p-1.5 rounded-md bg-bl-accent text-white hover:opacity-90"
            title="Add memory"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {project?.memoryNotes?.length ? (
          <section>
            <h4 className="text-[10px] uppercase text-bl-muted mb-2">Project profile</h4>
            <ul className="space-y-1">
              {project.memoryNotes.map((n, i) => (
                <li key={i} className="text-xs text-bl-text/80 px-2 py-1 rounded bg-bl-surface-2">
                  {n}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <h4 className="text-[10px] uppercase text-bl-muted mb-2">Workspace memory</h4>
          {memoryNotes.length === 0 ? (
            <p className="text-xs text-bl-muted">No workspace notes yet.</p>
          ) : (
            <ul className="space-y-1">
              {memoryNotes.map((n, i) => (
                <li
                  key={i}
                  className="flex items-start gap-1 text-xs px-2 py-1.5 rounded bg-bl-surface-2 group"
                >
                  <span className="flex-1">{n}</span>
                  <button
                    type="button"
                    onClick={() => removeMemoryNote(i)}
                    className="opacity-0 group-hover:opacity-100 p-0.5 text-bl-muted hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-[10px] uppercase text-bl-muted">AI action history</h4>
            {undoable && (
              <button
                type="button"
                onClick={() => {
                  const r = undoLast()
                  if (!r.ok) window.alert(r.message)
                }}
                className="inline-flex items-center gap-1 text-[10px] text-bl-accent hover:underline"
              >
                <Undo2 className="h-3 w-3" />
                Undo last edit
              </button>
            )}
          </div>
          {actions.length === 0 ? (
            <p className="text-xs text-bl-muted">No AI actions recorded.</p>
          ) : (
            <ul className="space-y-1 max-h-48 overflow-y-auto">
              {[...actions].reverse().slice(0, 12).map((a) => (
                <li key={a.id} className="text-[10px] px-2 py-1 rounded bg-bl-bg border border-bl-border/40">
                  <span
                    className={
                      a.status === 'accepted'
                        ? 'text-green-400'
                        : a.status === 'rejected'
                          ? 'text-bl-muted'
                          : 'text-amber-400'
                    }
                  >
                    [{a.status}]
                  </span>{' '}
                  {a.summary}
                  {a.filePath && (
                    <span className="block font-mono text-bl-muted truncate">{a.filePath}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
