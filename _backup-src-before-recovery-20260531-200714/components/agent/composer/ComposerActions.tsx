import {
  Check,
  X,
  Play,
  RotateCcw,
  MessageSquare,
  Square,
  Pause,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
interface ComposerActionsProps {
  busy: boolean
  reviewReady: boolean
  composerWorking: boolean
  hasPatches: boolean
  hasSelection: boolean
  isAutonomous?: boolean
  canCancel?: boolean
  onAcceptAll: () => void
  onRejectAll: () => void
  onApplySelected: () => void
  onRetry: () => void
  onExplain: () => void
  onCancel?: () => void
  onPause?: () => void
  onApproveRun?: () => void
  onRejectRun?: () => void
  pendingApproval?: boolean
  compact?: boolean
}

export function ComposerActions({
  busy,
  reviewReady,
  composerWorking,
  hasPatches,
  hasSelection,
  isAutonomous,
  canCancel,
  onAcceptAll,
  onRejectAll,
  onApplySelected,
  onRetry,
  onExplain,
  onCancel,
  onPause,
  onApproveRun,
  onRejectRun,
  pendingApproval,
  compact,
}: ComposerActionsProps) {
  const actionsEnabled = reviewReady && !busy
  const running = composerWorking

  return (
    <div
      className={cn(
        'shrink-0 flex flex-wrap items-center gap-1 border-t border-bl-border/25',
        compact ? 'pt-1 opacity-90' : 'pt-1.5'
      )}
    >
      {pendingApproval && isAutonomous && (
        <>
          <Button size="sm" variant="primary" type="button" onClick={onApproveRun}>
            <Check className="h-3.5 w-3.5" />
            Approve step
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={onRejectRun}>
            <X className="h-3.5 w-3.5" />
            Reject
          </Button>
        </>
      )}

      {canCancel && running && onCancel && (
        <Button size="sm" variant="ghost" type="button" onClick={onCancel} disabled={busy}>
          <Square className="h-3.5 w-3.5" />
          Cancel
        </Button>
      )}

      {isAutonomous && running && onPause && (
        <Button size="sm" variant="ghost" type="button" onClick={onPause}>
          <Pause className="h-3.5 w-3.5" />
          Pause
        </Button>
      )}

      {(reviewReady || hasPatches) && (
        <>
          <Button
            size="sm"
            variant="primary"
            type="button"
            disabled={!actionsEnabled || !hasPatches}
            onClick={onAcceptAll}
            className="ring-1 ring-violet-400/30"
          >
            <Check className="h-3 w-3" />
            Accept all
          </Button>
          <Button
            size="sm"
            variant="secondary"
            type="button"
            disabled={!actionsEnabled || !hasSelection}
            onClick={onApplySelected}
          >
            <Play className="h-3 w-3" />
            Apply selected
          </Button>
          <Button
            size="sm"
            variant="danger"
            type="button"
            disabled={!actionsEnabled || !hasPatches}
            onClick={onRejectAll}
          >
            <X className="h-3 w-3" />
            Reject all
          </Button>
        </>
      )}

      <Button size="sm" variant="ghost" type="button" disabled={composerWorking && busy} onClick={onExplain}>
        <MessageSquare className="h-3.5 w-3.5" />
        Explain changes
      </Button>

      <Button size="sm" variant="ghost" type="button" disabled={composerWorking && busy} onClick={onRetry}>
        <RotateCcw className="h-3.5 w-3.5" />
        Retry
      </Button>
    </div>
  )
}
