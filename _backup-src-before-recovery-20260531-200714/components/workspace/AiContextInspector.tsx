import { RefreshCw } from 'lucide-react'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { RelatedFilesPanel } from '@/components/workspace/RelatedFilesPanel'
import { usePerformanceStore } from '@/store/usePerformanceStore'

interface AiContextInspectorProps {
  projectId: string | null
}

export function AiContextInspector({ projectId }: AiContextInspectorProps) {
  const contextMarkdown = useWorkspaceStore((s) => s.contextMarkdown)
  const building = useWorkspaceStore((s) => s.building)
  const refreshContext = useWorkspaceStore((s) => s.refreshContext)
  const lastBuiltAt = useWorkspaceStore((s) => s.lastBuiltAt)

  const activePath = useEditorStore((s) => s.activePath)
  const tabs = useEditorStore((s) => s.tabs)
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const devServerStatus = useDesktopStore((s) => s.devServerStatus)
  const rankedFiles = usePerformanceStore((s) => s.rankedFiles)
  const tier = usePerformanceStore((s) => s.tier)

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      <div className="shrink-0 px-3 py-2 border-b border-bl-border/50 flex items-center gap-2">
        <button
          type="button"
          disabled={building || !projectId}
          onClick={() => void refreshContext()}
          className="inline-flex items-center gap-1 text-[10px] text-bl-accent hover:underline disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${building ? 'animate-spin' : ''}`} />
          {building ? 'Building…' : 'Refresh context'}
        </button>
        {lastBuiltAt > 0 && (
          <span className="text-[10px] text-bl-muted ml-auto">
            {new Date(lastBuiltAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      <div className="shrink-0 px-3 py-2 space-y-1 text-[11px] border-b border-bl-border/30">
        <Row label="Active file" value={activePath ?? '(none)'} mono />
        <Row label="Open tabs" value={String(tabs.length)} />
        <Row label="Preview" value={previewUrl || '(none)'} mono />
        <Row label="Dev server" value={devServerStatus} />
        <Row label="Tier" value={tier} />
        <Row
          label="Ranked files"
          value={rankedFiles.length ? rankedFiles.map((f) => f.path.split('/').pop()).join(', ') : '(on send)'}
        />
      </div>

      <div className="shrink-0 max-h-32 border-b border-bl-border/30 overflow-hidden flex flex-col">
        <p className="px-3 py-1 text-[10px] uppercase text-bl-muted">Related files</p>
        <RelatedFilesPanel projectId={projectId} />
      </div>

      <pre className="flex-1 overflow-auto p-3 text-[10px] leading-relaxed text-bl-muted whitespace-pre-wrap font-mono">
        {contextMarkdown || 'Context not built yet. Open a file or wait for sync.'}
      </pre>
    </div>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex gap-2">
      <span className="text-bl-muted shrink-0 w-20">{label}</span>
      <span className={mono ? 'font-mono truncate text-bl-text/90' : 'text-bl-text/90'}>{value}</span>
    </div>
  )
}
