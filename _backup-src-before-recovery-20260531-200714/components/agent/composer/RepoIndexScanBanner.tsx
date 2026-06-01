import { useState } from 'react'
import { FolderSearch } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useAppStore } from '@/store/useAppStore'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

export interface RepoIndexScanBannerProps {
  projectId: string | undefined
  desktop: boolean
  repoPath: string | null
  indexedCount: number | undefined
  /** When set, empty index is informational for greenfield create (not a hard block). */
  taskHint?: string
}

export function RepoIndexScanBanner({
  projectId,
  desktop,
  repoPath,
  indexedCount,
  taskHint,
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

  const greenfieldCreate = isGreenfieldCreatePrompt(taskHint)

  if (greenfieldCreate) {
    return (
      <div className="shrink-0 rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-2 text-[11px] text-violet-100/90">
        <p>
          <span className="font-medium text-violet-200">New app folder.</span> Run Agent will
          scaffold Vite + React, install dependencies, index files, then build your app — no manual
          scan required.
        </p>
      </div>
    )
  }

  return (
    <div className="shrink-0 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-100/90">
      <div className="flex items-start gap-2">
        <FolderSearch className="size-3.5 shrink-0 mt-0.5 text-sky-300" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p>
            <span className="font-medium text-sky-200">No indexed source files.</span> Scan the
            linked folder before Run Agent can edit your project.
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
    </div>
  )
}
