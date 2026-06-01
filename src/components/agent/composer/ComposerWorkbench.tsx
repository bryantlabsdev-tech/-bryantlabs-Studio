import { memo } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { AgentPatch } from '@/types/agent'
import { ComposerStreamingDiff } from '@/components/agent/composer/ComposerStreamingDiff'
import { ComposerRunStream } from '@/components/agent/composer/ComposerRunStream'
import { AgentRunPanel } from '@/components/agent/AgentRunPanel'
import { AgentPatchDebug } from '@/components/agent/AgentPatchDebug'
import type { PatchGenerationDebug } from '@/types/agent'
import { useComposerStore, isComposerWorking } from '@/store/useComposerStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'

export interface ComposerWorkbenchProps {
  patches: AgentPatch[]
  selectedPatchId: string | null
  error: string | null
  patchDebug: PatchGenerationDebug[]
  patchErrorDetail: string | null
  onSelectPatch: (id: string) => void
  onOpenInEditor: (path: string) => void
  onRejectPatch: (id: string) => void
  onCancel?: () => void
}

/** Composer main column — live stream during autonomous runs; review UI when idle */
export const ComposerWorkbench = memo(function ComposerWorkbench(props: ComposerWorkbenchProps) {
  const {
    patches,
    selectedPatchId,
    error,
    patchDebug,
    patchErrorDetail,
    onSelectPatch,
    onCancel,
  } = props

  const toolSteps = useComposerStore((s) => s.toolSteps)
  const runSource = useComposerStore((s) => s.runSource)
  const phase = useComposerStore((s) => s.phase)
  const revealedPatchIds = useComposerStore((s) => s.revealedPatchIds)
  const isStreaming = useComposerStore((s) => s.isStreaming)
  const composerWorking = useComposerStore((s) => isComposerWorking(s))

  const activeRun = useAgentRunStore((s) => s.activeRun)
  const liveAutonomous = runSource === 'autonomous' && toolSteps.length > 0
  const waitingForApproval = activeRun?.status === 'waiting_user'
  const showReviewDiff =
    waitingForApproval ||
    !liveAutonomous ||
    phase === 'review' ||
    phase === 'done' ||
    phase === 'error'

  const effectiveRevealed =
    revealedPatchIds.length > 0 ? revealedPatchIds : patches.map((p) => p.id)

  return (
    <main className="flex flex-1 flex-col min-w-0 min-h-0 gap-1 overflow-hidden w-full min-h-[120px]">
      <AgentRunPanel />
      <ComposerRunStream />

      {showReviewDiff && patches.length > 0 && (
        <ComposerStreamingDiff
          patches={patches}
          revealedPatchIds={effectiveRevealed}
          selectedPatchId={selectedPatchId}
          onSelectPatch={onSelectPatch}
          isStreaming={composerWorking && isStreaming}
          className="flex-1 min-h-[120px]"
        />
      )}

      {(patchDebug.length > 0 || patchErrorDetail) && !liveAutonomous && (
        <AgentPatchDebug debug={patchDebug} errorMessage={patchErrorDetail} />
      )}

      {error && (
        <div className="shrink-0 text-[11px] text-red-400 flex items-center gap-1">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      )}

      {composerWorking && onCancel && !liveAutonomous && (
        <div className="shrink-0 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-[10px] text-bl-muted hover:text-bl-text underline"
          >
            Cancel generation
          </button>
        </div>
      )}
    </main>
  )
})
