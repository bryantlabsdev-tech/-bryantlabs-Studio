import { Play, Square, RotateCcw, FolderOpen, ExternalLink, Terminal } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { getElectronAPI } from '@/lib/electron/api'
import { friendlyToolError } from '@/lib/system-tools'
import { isDevServerCommand } from '@/lib/dev-server-command'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { resolveActivePreviewUrl } from '@/lib/preview-url'

interface DevServerControlsProps {
  projectId: string | null
  onNeedRepo?: () => void
}

export function DevServerControls({ projectId, onNeedRepo }: DevServerControlsProps) {
  const projects = useAppStore((s) => s.projects)
  const repoPath = useDesktopStore((s) => s.repoPath)
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const devServerCommand = useDesktopStore((s) => s.devServerCommand)
  const setDevServerCommand = useDesktopStore((s) => s.setDevServerCommand)
  const devServerStatus = useDesktopStore((s) => s.devServerStatus)
  const devServerSession = useDesktopStore((s) => s.devServerSession)
  const setDevServerStatus = useDesktopStore((s) => s.setDevServerStatus)
  const setRepoPath = useDesktopStore((s) => s.setRepoPath)
  const setCenterTab = useDesktopStore((s) => s.setCenterTab)

  const projectName = projects.find((p) => p.id === projectId)?.name
  const session = devServerSession
  const processAlive = session?.processAlive ?? session?.alive ?? false
  const displayUrl = resolveActivePreviewUrl({
    runtimePreviewUrl: session?.previewUrl,
    storedPreviewUrl: previewUrl,
    processAlive,
    devServerStarting: devServerStatus === 'starting',
  })
  const cmd = devServerCommand.trim()
  const isDevCmd = isDevServerCommand(cmd)

  const statusColor =
    devServerStatus === 'running'
      ? 'text-bl-success'
      : devServerStatus === 'error'
        ? 'text-bl-danger'
        : devServerStatus === 'starting'
          ? 'text-bl-accent'
          : 'text-bl-muted'

  async function handleLinkFolder() {
    if (!projectId) return
    const api = getElectronAPI()
    if (!api) return
    const res = await api.selectRepoFolder(projectId)
    if (res.ok && res.path) setRepoPath(res.path)
  }

  async function handleRun() {
    if (!projectId || !repoPath) {
      onNeedRepo?.()
      return
    }
    if (!cmd) return
    const api = getElectronAPI()
    const res = await api?.runProjectCommand(projectId, cmd)
    if (!res?.ok) {
      alert(friendlyToolError(res?.error ?? 'Command failed'))
    }
  }

  async function handleStart() {
    if (!projectId) return
    if (!repoPath) {
      onNeedRepo?.()
      return
    }
    if (!cmd) return
    if (!isDevCmd) {
      alert('Start is for dev servers only (npm run dev, vite, next dev). Use Run for install/build/test.')
      return
    }
    const ok = window.confirm(
      `Start dev server?\n\nCommand: ${cmd}\nDirectory: ${repoPath}`
    )
    if (!ok) return
    const api = getElectronAPI()
    const res = await api?.startDevServer(projectId, cmd)
    if (!res?.ok) {
      alert(friendlyToolError(res?.error ?? 'Failed to start dev server'))
      return
    }
    if (res.warning) {
      console.info('[dev-server]', res.warning)
    }
    const store = useDesktopStore.getState()
    store.setPreviewReachable(false)
    if (!res.reused) store.setPreviewUrl('', projectId)
    setDevServerStatus(res.reused ? 'running' : 'starting')
    void api?.getDevServerStatus(projectId).then((p) => {
      useDesktopStore.getState().setDevServerSession(p.session)
      useDesktopStore.getState().setDevServerStatus(p.status)
    })
  }

  async function handleStop() {
    if (!projectId) return
    const ok = window.confirm('Stop the dev server for this project?')
    if (!ok) return
    await getElectronAPI()?.stopDevServer(projectId)
    setDevServerStatus('stopped')
    useDesktopStore.getState().setDevServerSession(null)
  }

  async function handleRestart() {
    if (!projectId || !repoPath) {
      onNeedRepo?.()
      return
    }
    if (!isDevCmd) {
      alert('Restart applies to dev server commands only.')
      return
    }
    const ok = window.confirm(
      `Restart dev server?\n\nCommand: ${cmd}\nDirectory: ${repoPath}`
    )
    if (!ok) return
    setDevServerStatus('starting')
    const store = useDesktopStore.getState()
    store.setPreviewUrl('', projectId)
    store.setPreviewReachable(false)
    const res = await getElectronAPI()?.restartDevServer(projectId, cmd)
    if (!res?.ok) alert(friendlyToolError(res?.error ?? 'Restart failed'))
  }

  return (
    <div className="flex flex-col gap-1.5 p-2 border-b border-bl-border bg-bl-surface text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" type="button" onClick={handleLinkFolder} disabled={!projectId}>
          <FolderOpen className="h-3.5 w-3.5" />
          Link folder
        </Button>
        <input
          value={devServerCommand}
          onChange={(e) => setDevServerCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void (isDevCmd ? handleStart() : handleRun())
            }
            if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
              e.preventDefault()
              void handleRun()
            }
          }}
          className="rounded border border-bl-border bg-bl-bg px-2 py-1 font-mono flex-1 min-w-[120px] max-w-md"
          title="Shell command (Run) or dev server command (Start)"
          placeholder={isDevCmd ? 'npm run dev' : 'npm install'}
        />
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => void handleRun()}
          disabled={!repoPath || !cmd}
          title="Run any command (install, build, test) — no --port"
        >
          <Terminal className="h-3.5 w-3.5" />
          Run
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="button"
          onClick={() => void handleStart()}
          disabled={!repoPath || !cmd || !isDevCmd || devServerStatus === 'starting'}
          title={isDevCmd ? 'Start dev server with port assignment' : 'Use a dev command (npm run dev)'}
        >
          <Play className="h-3.5 w-3.5" />
          Start
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={handleStop}
          disabled={devServerStatus === 'stopped' && !session?.alive}
        >
          <Square className="h-3.5 w-3.5" />
          Stop
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => void handleRestart()}
          disabled={!repoPath || !isDevCmd}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restart
        </Button>
        <span className={cn('font-semibold uppercase flex items-center gap-1', statusColor)}>
          {devServerStatus === 'running' && (
            <span className="h-1.5 w-1.5 rounded-full bg-bl-success animate-pulse" />
          )}
          {devServerStatus}
        </span>
      </div>
      <p className="text-[10px] text-bl-muted pl-1">
        <strong className="text-bl-text/80">Run</strong> — one-off commands (npm install, build, test).{' '}
        <strong className="text-bl-text/80">Start</strong> — dev server only (runs{' '}
        <code className="font-mono">npm run dev -- --port …</code>).
      </p>
      {(session || displayUrl) && (
        <div className="flex flex-wrap items-center gap-2 pl-1 text-[10px] text-bl-muted">
          {projectName && (
            <span>
              Project: <span className="text-bl-text">{projectName}</span>
            </span>
          )}
          {session?.port != null && (
            <span>
              Port: <span className="font-mono text-bl-text">{session.port}</span>
            </span>
          )}
          {displayUrl && (
            <span className="font-mono truncate max-w-[280px]" title={displayUrl}>
              {displayUrl}
            </span>
          )}
          {displayUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="!py-0 !px-1.5 h-6"
              onClick={() => setCenterTab('preview')}
            >
              <ExternalLink className="h-3 w-3" />
              Open preview
            </Button>
          )}
        </div>
      )}
      <span className="text-[10px] text-bl-muted font-mono truncate pl-1" title={repoPath ?? undefined}>
        {repoPath ?? 'No repo path — link folder for terminal/preview'}
      </span>
    </div>
  )
}
