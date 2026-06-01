import { useState } from 'react'
import { FolderKanban, Plus, Save, Trash2 } from 'lucide-react'
import { useNewProjectDialogStore } from '@/store/useNewProjectDialogStore'
import { useAppStore } from '@/store/useAppStore'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import type { ProjectProfile } from '@/types'
import { ProjectProfilePanel } from '@/components/projects/ProjectProfilePanel'

const FIELDS: { key: keyof ProjectProfile; label: string; rows?: number }[] = [
  { key: 'purpose', label: 'App Purpose', rows: 3 },
  { key: 'techStack', label: 'Tech Stack', rows: 2 },
  { key: 'currentStatus', label: 'Current Status', rows: 3 },
  { key: 'importantNotes', label: 'Important Notes', rows: 4 },
  { key: 'commonCommands', label: 'Common Commands', rows: 4 },
  { key: 'environmentNotes', label: 'Environment Notes', rows: 3 },
  { key: 'deploymentInfo', label: 'Deployment Info', rows: 3 },
  { key: 'knownBugs', label: 'Known Bugs', rows: 3 },
  { key: 'nextFeatures', label: 'Next Features', rows: 3 },
]

export function ProjectsPage() {
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const setActiveProject = useAppStore((s) => s.setActiveProject)
  const updateProject = useAppStore((s) => s.updateProject)

  const active = projects.find((p) => p.id === activeProjectId) ?? projects[0]
  const [draft, setDraft] = useState<ProjectProfile | null>(null)
  const [saved, setSaved] = useState(false)
  const openNewProject = useNewProjectDialogStore((s) => s.openDialog)

  const editing = draft ?? active

  function updateField(key: keyof ProjectProfile, value: string) {
    if (!editing) return
    setDraft({ ...editing, [key]: value })
  }

  async function handleSave() {
    if (!draft && !active) return
    const toSave = draft ?? active
    await updateProject(toSave)
    setDraft(null)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  async function removeMemoryNote(index: number) {
    if (!editing) return
    const notes = editing.memoryNotes.filter((_, i) => i !== index)
    const updated = { ...editing, memoryNotes: notes }
    setDraft(updated)
    await updateProject(updated)
  }

  if (!editing) {
    return (
      <div className="p-8 text-center text-bl-muted">No projects found. Reload the app.</div>
    )
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4 flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-bl-accent" />
            Project Workspace
          </h1>
          <p className="text-sm text-bl-muted mt-1">
            Fill in context once — the AI uses it in every chat for this project.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => openNewProject()}>
          <Plus className="h-4 w-4" />
          New project
        </Button>
      </div>

      <div className="flex flex-col lg:flex-row min-h-0">
        <div className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-bl-border p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setActiveProject(p.id)
                setDraft(null)
              }}
              className={`shrink-0 lg:shrink rounded-lg px-3 py-2.5 text-sm text-left transition-colors ${
                editing.id === p.id
                  ? 'bg-bl-accent/15 text-bl-accent-hover font-medium'
                  : 'text-bl-muted hover:bg-bl-surface-2'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="flex-1 p-4 space-y-4 max-w-3xl">
          <Card>
            <CardHeader>
              <CardTitle>Agent profile</CardTitle>
            </CardHeader>
            <ProjectProfilePanel
              project={editing}
              onSave={async (p) => {
                await updateProject(p)
                setDraft(null)
              }}
            />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{editing.name} — extended notes</CardTitle>
              <Button onClick={handleSave}>
                <Save className="h-4 w-4" />
                {saved ? 'Saved' : 'Save'}
              </Button>
            </CardHeader>
            <div className="space-y-4">
              {FIELDS.map(({ key, label, rows }) => (
                <TextArea
                  key={key}
                  label={label}
                  rows={rows ?? 3}
                  value={String(editing[key] ?? '')}
                  onChange={(e) => updateField(key, e.target.value)}
                  placeholder={`Add ${label.toLowerCase()}…`}
                />
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Project Memory</CardTitle>
            </CardHeader>
            {editing.memoryNotes.length === 0 ? (
              <p className="text-sm text-bl-muted">
                Save useful AI responses from the chat with &quot;Save to Memory&quot;, or add notes here later.
              </p>
            ) : (
              <ul className="space-y-3">
                {editing.memoryNotes.map((note, i) => (
                  <li
                    key={i}
                    className="flex gap-2 rounded-lg border border-bl-border bg-bl-surface-2 p-3 text-sm"
                  >
                    <p className="flex-1 whitespace-pre-wrap">{note}</p>
                    <button
                      type="button"
                      onClick={() => removeMemoryNote(i)}
                      className="shrink-0 text-bl-muted hover:text-bl-danger p-1"
                      aria-label="Remove note"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
