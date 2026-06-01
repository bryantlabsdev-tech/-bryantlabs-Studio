import { Link } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useAgentStore } from '@/store/useAgentStore'
import { WorkspaceMemoryPanel } from '@/components/workspace/WorkspaceMemoryPanel'

export function AgentMemoryTab() {
  const project = useAppStore((s) => {
    const p = s.projects.find((x) => x.id === s.activeProjectId)
    return p
  })
  const session = useAgentStore((s) => s.session)

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 p-4 pb-2 space-y-2 text-sm max-w-2xl border-b border-bl-border/40">
        <h3 className="font-semibold">Memory & context</h3>
        <p className="text-bl-muted text-xs">
          Workspace memory is injected into every AI request. Data is stored locally per project.
        </p>
        {project && (
          <div className="rounded-lg border border-bl-border bg-bl-surface-2 p-3 space-y-1">
            <p>
              <span className="text-bl-muted">Active project:</span> {project.name}
            </p>
            {project.currentGoal ? (
              <p className="text-bl-muted text-xs">
                <span className="text-bl-text/80">Goal:</span> {project.currentGoal}
              </p>
            ) : project.purpose ? (
              <p className="text-bl-muted text-xs">{project.purpose}</p>
            ) : null}
          </div>
        )}
        {session && (
          <p className="text-xs text-bl-muted">
            Agent session: {session.title} · {session.messages.length} messages ·{' '}
            <Link to="/" className="text-bl-accent underline">
              Open Assistant
            </Link>
          </p>
        )}
      </div>
      <div className="flex-1 min-h-0">
        <WorkspaceMemoryPanel />
      </div>
    </div>
  )
}
