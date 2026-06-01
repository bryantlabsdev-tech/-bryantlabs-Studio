import type { AgentPatch } from '@/types/agent'
import { summarizePatchConfidence } from '@/lib/agent/confidence'
import { AlertTriangle } from 'lucide-react'

interface PatchConfidenceSummaryProps {
  patches: AgentPatch[]
}

export function PatchConfidenceSummary({ patches }: PatchConfidenceSummaryProps) {
  const summary = summarizePatchConfidence(patches)
  if (patches.length === 0 || !patches[0]?.confidence) return null

  return (
    <div className="rounded-xl border border-bl-border bg-bl-surface-2/60 px-3 py-2 text-xs space-y-1">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Avg confidence:{' '}
          <strong className="tabular-nums">{summary.averageScore}/100</strong>
        </span>
        <span>
          Lowest: <strong className="tabular-nums">{summary.minScore}</strong>
        </span>
        <span className="text-bl-muted">
          {summary.labels.join(' · ')}
        </span>
      </div>
      {summary.uncertainFiles.length > 0 && (
        <p className="flex items-start gap-1.5 text-bl-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            Uncertain files ({summary.uncertainFiles.length}):{' '}
            <span className="font-mono">{summary.uncertainFiles.join(', ')}</span>
          </span>
        </p>
      )}
    </div>
  )
}
