import type { AgentPatch } from '@/types/agent'
import { computeLineDiff, formatDiffText } from '@/lib/agent/diff'
import { CopyButton } from '@/components/ui/CopyButton'
import { cn } from '@/lib/utils'
import { PatchConfidenceBadge } from '@/components/agent/PatchConfidenceBadge'
import { PatchConfidenceSummary } from '@/components/agent/PatchConfidenceSummary'

interface AgentDiffPanelProps {
  patches: AgentPatch[]
  selectedId: string | null
  onSelect: (id: string) => void
}

export function AgentDiffPanel({ patches, selectedId, onSelect }: AgentDiffPanelProps) {
  const selected = patches.find((p) => p.id === selectedId) ?? patches[0]

  if (patches.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-bl-muted text-center">
        Approve a plan and generate patches to preview diffs here.
      </div>
    )
  }

  const before = selected.beforeContent ?? ''
  const after = selected.action === 'delete' ? '' : selected.content
  const diffLines = selected.action === 'create' ? [] : computeLineDiff(before, after)
  const diffText =
    selected.action === 'create'
      ? `(new file)\n\n${after.slice(0, 4000)}`
      : selected.action === 'delete'
        ? `(delete file)\n\n${before.slice(0, 2000)}`
        : formatDiffText(diffLines)

  return (
    <div className="flex h-full flex-col min-h-0">
      <div className="border-b border-bl-border p-2 shrink-0 space-y-2">
        <PatchConfidenceSummary patches={patches} />
        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
        {patches.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelect(p.id)}
            className={cn(
              'rounded px-2 py-1 text-xs font-mono border truncate max-w-full',
              selected.id === p.id
                ? 'border-bl-accent bg-bl-accent/15'
                : 'border-bl-border hover:bg-bl-surface-2',
              (p.uncertain || p.confidence?.isUncertainFile) && 'border-bl-warning text-bl-warning'
            )}
          >
            {p.confidence != null && (
              <span className="mr-1 tabular-nums">{p.confidence.score}</span>
            )}
            {p.action} {p.path}
          </button>
        ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 min-h-0">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="space-y-2 min-w-0 flex-1">
            {selected.confidence && (
              <PatchConfidenceBadge confidence={selected.confidence} />
            )}
            <p className="text-sm font-semibold font-mono">{selected.path}</p>
            <p className="text-xs text-bl-muted">{selected.summary || selected.reason}</p>
            <p className="text-[10px] text-bl-muted uppercase">{selected.kind}</p>
            {selected.kind === 'find_replace' && selected.find != null && (
              <div className="mt-2 space-y-1 text-xs font-mono">
                <p className="text-bl-danger">− {selected.find.slice(0, 200)}</p>
                <p className="text-bl-success">+ {selected.replace?.slice(0, 200)}</p>
              </div>
            )}
            {selected.validationNote && (
              <p className="text-xs text-bl-warning mt-1">{selected.validationNote}</p>
            )}
            {selected.uncertain && (
              <p className="text-xs text-bl-warning mt-1">⚠ Uncertain change — review carefully</p>
            )}
          </div>
          <CopyButton text={diffText} label="Copy diff" />
        </div>
        <pre className="text-xs leading-relaxed rounded-lg bg-bl-surface-2 border border-bl-border p-3 overflow-x-auto whitespace-pre-wrap">
          {diffText}
        </pre>
      </div>
    </div>
  )
}
