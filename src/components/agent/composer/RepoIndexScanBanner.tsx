import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { useAppStore } from '@/store/useAppStore'

export interface RepoIndexScanBannerProps {
  projectId: string | undefined
  desktop: boolean
  repoPath: string | null
  indexedCount: number | undefined
  /** Accepted for compatibility; readiness is driven by workspace state, not prompt text. */
  taskHint?: string
}

export function RepoIndexScanBanner({
  projectId,
  desktop,
  repoPath,
  indexedCount,
}: RepoIndexScanBannerProps) {
  const rescanRepo = useAppStore((s) => s.rescanRepo)
  const scanning = useAppStore((s) => s.repoScanCount !== null)
  const [scanError, setScanError] = useState<string | null>(null)

  if (!desktop || !projectId) return null
  if (indexedCount && indexedCount > 0) return null

  async function handleScan() {
    if (!projectId) return
    setScanError(null)
    try {
      await rescanRepo(projectId)
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Scan failed')
    }
  }

  if (!repoPath) {
    return (
      <div className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100/90">
        <p className="font-medium text-amber-200">Link your app project</p>
        <p className="mt-0.5 text-amber-100/80">
          Settings → Select folder → choose the React/Vite app (not the BLAI IDE folder).
        </p>
      </div>
    )
  }

  // A linked folder with nothing indexed is a brand-new/empty project that is
  // ready to scaffold — Run Agent scaffolds and indexes automatically. Framing
  // this as a hard "No indexed source files" block was misleading and prompt
  // dependent. The Scan affordance stays for the case of linking an *existing*
  // project whose index was cleared.
  return (
    <div className="shrink-0 rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-2 text-[11px] text-violet-100/90">
      <div className="min-w-0 flex-1 space-y-1.5">
        <p>
          <span className="font-medium text-violet-200">Empty project — ready to scaffold.</span>{' '}
          Run Agent will scaffold Vite + React, install dependencies, index files, then build your
          app — no manual scan required.
        </p>
        <p className="text-violet-100/70">
          Linking an existing project? Scan it first so the agent can edit your files.
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 text-[11px]"
          disabled={scanning}
          onClick={() => void handleScan()}
        >
          {scanning ? 'Scanning…' : 'Scan project'}
        </Button>
        {scanError && <p className="text-rose-300/90">{scanError}</p>}
      </div>
    </div>
  )
}
