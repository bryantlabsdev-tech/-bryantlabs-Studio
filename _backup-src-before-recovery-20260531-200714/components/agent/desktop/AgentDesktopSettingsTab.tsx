import { Link } from 'react-router-dom'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useActiveProjectStore } from '@/store/useActiveProjectStore'
import { useAppStore } from '@/store/useAppStore'
import { SystemToolsCard } from '@/components/settings/SystemToolsCard'
import { Button } from '@/components/ui/Button'
import { resetBlaiState } from '@/lib/reset-blai-state'
import { activateProject } from '@/lib/active-project'
import { ProjectProfilePanel } from '@/components/projects/ProjectProfilePanel'

interface AgentDesktopSettingsTabProps {
  projectId: string | null
  onRescan?: () => void | Promise<void>
}

export function AgentDesktopSettingsTab({ projectId, onRescan }: AgentDesktopSettingsTabProps) {
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const setPreviewUrl = useDesktopStore((s) => s.setPreviewUrl)
  const devServerCommand = useDesktopStore((s) => s.devServerCommand)
  const setDevServerCommand = useDesktopStore((s) => s.setDevServerCommand)
  const activeRoot = useActiveProjectStore((s) => s.project?.rootPath)
  const desktopRepo = useDesktopStore((s) => s.repoPath)
  const repoPath = activeRoot ?? desktopRepo
  const selectRepoFolder = useAppStore((s) => s.selectRepoFolder)
  const updateProject = useAppStore((s) => s.updateProject)
  const project = useAppStore((s) => s.projects.find((p) => p.id === projectId))

  async function handleLinkFolder() {
    if (!projectId) return
    try {
      await selectRepoFolder(projectId)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to link folder')
    }
  }

  async function handleResetState() {
    const ok = window.confirm(
      'Reset BLAI state?\n\nClears stale preview URLs, patch review, tabs, and dev server sessions. Your project files on disk are not deleted.'
    )
    if (!ok) return
    await resetBlaiState(projectId)
    if (projectId) await activateProject(projectId)
    alert('BLAI state reset.')
  }

  return (
    <div className="p-4 space-y-6 text-sm max-w-lg overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Workspace</h3>
        <Link to="/settings" className="text-xs text-violet-400 hover:underline">
          Ollama & models →
        </Link>
      </div>

      {project && (
        <div className="rounded-lg border border-bl-border bg-bl-surface-2/40 p-3">
          <ProjectProfilePanel
            project={project}
            compact
            onSave={updateProject}
          />
        </div>
      )}

      <div className="space-y-2">
        <label className="text-xs font-semibold uppercase text-bl-muted">Repo folder</label>
        <p className="font-mono text-xs break-all bg-bl-surface-2 border border-bl-border rounded-lg p-2">
          {repoPath ?? 'Not linked — terminal and npm need a folder'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={handleLinkFolder} disabled={!projectId}>
            Select folder…
          </Button>
          {onRescan && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void onRescan()}>
              Rescan index
            </Button>
          )}
        </div>
        <p className="text-xs text-bl-muted">
          Link the same folder you open in Cursor, then rescan so the agent can read and patch files.
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-xs font-semibold uppercase text-bl-muted">Preview URL</label>
        <input
          type="url"
          value={previewUrl}
          onChange={(e) => setPreviewUrl(e.target.value, projectId ?? undefined)}
          className="w-full rounded-lg border border-bl-border bg-bl-bg px-3 py-2 font-mono text-xs"
        />
      </div>

      <div className="space-y-2">
        <label className="text-xs font-semibold uppercase text-bl-muted">Dev server command</label>
        <input
          value={devServerCommand}
          onChange={(e) => setDevServerCommand(e.target.value)}
          className="w-full rounded-lg border border-bl-border bg-bl-bg px-3 py-2 font-mono text-xs"
          placeholder="npm run dev"
        />
        <p className="text-xs text-bl-muted">Started from Dev Logs — uses your login shell PATH.</p>
      </div>

      <SystemToolsCard />

      <div className="space-y-2 pt-4 border-t border-bl-border">
        <label className="text-xs font-semibold uppercase text-bl-muted">Troubleshooting</label>
        <Button type="button" size="sm" variant="ghost" onClick={() => void handleResetState()}>
          Reset BLAI state
        </Button>
        <p className="text-xs text-bl-muted">
          Clears stale sessions, preview URLs, patch queues, and duplicate tabs. Does not delete your repo files.
        </p>
      </div>
    </div>
  )
}
