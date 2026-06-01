import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Terminal } from 'lucide-react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import type { SystemToolsSettings, SystemToolsSnapshot } from '@/types'
import { useAppStore } from '@/store/useAppStore'
import {
  applySystemToolOverrides,
  fetchSystemTools,
  NPM_NOT_FOUND_MESSAGE,
} from '@/lib/system-tools'
import { isElectronDesktop } from '@/lib/platform'

function statusLabel(status: SystemToolsSnapshot['status']): string {
  switch (status) {
    case 'ready':
      return 'Detected'
    case 'partial':
      return 'Partially detected'
    default:
      return 'Not found'
  }
}

function statusClass(status: SystemToolsSnapshot['status']): string {
  switch (status) {
    case 'ready':
      return 'text-bl-success'
    case 'partial':
      return 'text-bl-warning'
    default:
      return 'text-bl-danger'
  }
}

export function SystemToolsCard() {
  const settings = useAppStore((s) => s.settings)
  const setSettings = useAppStore((s) => s.setSettings)
  const desktop = isElectronDesktop()

  const [snapshot, setSnapshot] = useState<SystemToolsSnapshot | null>(null)
  const [nodePath, setNodePath] = useState(settings.systemTools?.nodePath ?? '')
  const [npmPath, setNpmPath] = useState(settings.systemTools?.npmPath ?? '')
  const [npxPath, setNpxPath] = useState(settings.systemTools?.npxPath ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async (force = false) => {
    if (!desktop) return
    setBusy(true)
    try {
      const snap = await fetchSystemTools(force)
      if (snap) setSnapshot(snap)
    } finally {
      setBusy(false)
    }
  }, [desktop])

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    setNodePath(settings.systemTools?.nodePath ?? '')
    setNpmPath(settings.systemTools?.npmPath ?? '')
    setNpxPath(settings.systemTools?.npxPath ?? '')
  }, [settings.systemTools])

  async function refreshDetection() {
    setMsg(null)
    await load(true)
    setMsg('Detection refreshed')
    setTimeout(() => setMsg(null), 2500)
  }

  async function saveOverrides() {
    const overrides: SystemToolsSettings = {
      nodePath: nodePath.trim() || undefined,
      npmPath: npmPath.trim() || undefined,
      npxPath: npxPath.trim() || undefined,
    }
    await setSettings({ systemTools: overrides })
    if (desktop) {
      const snap = await applySystemToolOverrides(overrides)
      if (snap) setSnapshot(snap)
    }
    setMsg('System tool paths saved')
    setTimeout(() => setMsg(null), 2500)
  }

  if (!desktop) {
    return (
      <Card className="space-y-3">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4" />
            System Tools
          </CardTitle>
        </CardHeader>
        <p className="text-sm text-bl-muted">
          Node/npm auto-detection is available in the BryantLabs Agent desktop app.
        </p>
      </Card>
    )
  }

  return (
    <Card className="space-y-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Terminal className="h-4 w-4" />
          System Tools
        </CardTitle>
        <p className="text-xs text-bl-muted">
          BryantLabs Agent finds Node, npm, and npx on your Mac and uses full paths for installs,
          dev servers, terminal, and agent commands.
        </p>
      </CardHeader>

      {msg && (
        <p className="text-sm text-bl-success rounded-lg bg-bl-success/10 border border-bl-success/30 px-3 py-2">
          {msg}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-bl-muted">Detection status:</span>
        <span className={statusClass(snapshot?.status ?? 'missing')}>
          {statusLabel(snapshot?.status ?? 'missing')}
        </span>
        {snapshot?.detectedAt ? (
          <span className="text-xs text-bl-muted">
            ({new Date(snapshot.detectedAt).toLocaleTimeString()})
          </span>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void refreshDetection()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          Refresh detection
        </Button>
      </div>

      {snapshot?.status === 'missing' && (
        <p className="text-sm text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
          {NPM_NOT_FOUND_MESSAGE}
        </p>
      )}

      <div className="space-y-3 rounded-lg border border-bl-border bg-bl-bg/50 p-3">
        <p className="text-xs font-medium text-bl-muted uppercase tracking-wide">Detected paths</p>
        <ToolRow label="Node" path={snapshot?.node} source={snapshot?.sources?.node} />
        <ToolRow label="npm" path={snapshot?.npm} source={snapshot?.sources?.npm} />
        <ToolRow label="npx" path={snapshot?.npx} source={snapshot?.sources?.npx} />
      </div>

      <div className="space-y-3">
        <p className="text-xs font-medium text-bl-muted uppercase tracking-wide">
          Manual override (optional)
        </p>
        <Input
          label="Node path"
          value={nodePath}
          onChange={(e) => setNodePath(e.target.value)}
          placeholder={snapshot?.node ?? '/opt/homebrew/bin/node'}
          className="font-mono text-xs"
        />
        <Input
          label="npm path"
          value={npmPath}
          onChange={(e) => setNpmPath(e.target.value)}
          placeholder={snapshot?.npm ?? '/opt/homebrew/bin/npm'}
          className="font-mono text-xs"
        />
        <Input
          label="npx path"
          value={npxPath}
          onChange={(e) => setNpxPath(e.target.value)}
          placeholder={snapshot?.npx ?? '/opt/homebrew/bin/npx'}
          className="font-mono text-xs"
        />
        <Button type="button" variant="secondary" className="w-full" onClick={() => void saveOverrides()}>
          Save tool paths
        </Button>
      </div>
    </Card>
  )
}

function ToolRow({
  label,
  path,
  source,
}: {
  label: string
  path: string | null | undefined
  source?: string
}) {
  return (
    <div>
      <p className="text-xs text-bl-muted">{label}</p>
      <p className="text-xs font-mono text-bl-text break-all">{path ?? '—'}</p>
      {source && path ? (
        <p className="text-[10px] text-bl-muted mt-0.5">via {source}</p>
      ) : null}
    </div>
  )
}
