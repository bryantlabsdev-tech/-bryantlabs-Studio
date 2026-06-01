import type { PatchConfidence } from '@/types/agent'
import { labelColor } from '@/lib/agent/confidence'
import {
  getConfidenceTier,
  confidenceTierHint,
  confidenceTierLabel,
} from '@/lib/agent/confidence-tier'
import { cn } from '@/lib/utils'

interface PatchConfidenceBadgeProps {
  confidence: PatchConfidence
  compact?: boolean
}

export function PatchConfidenceBadge({ confidence, compact }: PatchConfidenceBadgeProps) {
  const tier = getConfidenceTier(confidence.score)
  const scoreColor =
    tier === 'safe'
      ? 'text-emerald-400'
      : tier === 'moderate'
        ? 'text-violet-300'
        : 'text-amber-300'

  return (
    <div className={cn('rounded-md border p-2 space-y-1', labelColor(confidence.label))}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('text-base font-bold tabular-nums', scoreColor)}>
          {confidence.score}
        </span>
        <span className="text-[10px] uppercase opacity-70">/ 100</span>
        <span
          className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-current"
          title={confidenceTierHint(tier)}
        >
          {confidenceTierLabel(tier)}
        </span>
        <span className="text-[9px] text-bl-muted/70 hidden sm:inline">{confidenceTierHint(tier)}</span>
        <span className="text-[10px] font-medium px-1 py-0.5 rounded bg-black/20 opacity-80">
          {confidence.label}
        </span>
        {confidence.isUncertainFile && (
          <span className="text-[10px] font-semibold uppercase text-bl-warning">
            Uncertain file
          </span>
        )}
      </div>
      {!compact && (
        <>
          <p className="text-xs leading-snug opacity-95">{confidence.explanation}</p>
          <p className="text-[10px] uppercase tracking-wide opacity-70">
            Logic: {confidence.logicBasis}
            {confidence.fileVerified ? ' · file verified in index' : ' · file not fully verified'}
          </p>
          {confidence.verifiedAspects.length > 0 && (
            <div className="text-[11px]">
              <span className="font-semibold text-bl-success">Verified: </span>
              {confidence.verifiedAspects.join(' · ')}
            </div>
          )}
          {confidence.inferredAspects.length > 0 && (
            <div className="text-[11px]">
              <span className="font-semibold text-bl-warning">Inferred: </span>
              {confidence.inferredAspects.join(' · ')}
            </div>
          )}
        </>
      )}
    </div>
  )
}
