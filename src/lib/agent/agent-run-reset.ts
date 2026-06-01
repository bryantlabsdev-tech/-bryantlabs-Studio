import type { AgentRunStatus } from '@/types/agent-run'
import { resetComposerSyncCursor } from '@/lib/agent/composer-sync'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAgentStore } from '@/store/useAgentStore'
import { useComposerStore } from '@/store/useComposerStore'

const TERMINAL_FAILURE: AgentRunStatus[] = [
  'failed',
  'failed_needs_user',
  'failed_no_edits',
  'failed_no_full_content',
  'partial_applied',
  'verification_failed',
  'cancelled',
]

function isTerminalFailure(status: AgentRunStatus): boolean {
  return TERMINAL_FAILURE.includes(status)
}

/**
 * Reset agent/composer UI when the active project changes or a stale failed run
 * would otherwise surface errors before the user submits a new task.
 */
export function onActiveProjectChanged(
  previousProjectId: string | null,
  nextProjectId: string | null
): void {
  const runStore = useAgentRunStore.getState()
  const ar = runStore.activeRun
  const composer = useComposerStore.getState()

  const projectChanged =
    previousProjectId != null &&
    nextProjectId != null &&
    previousProjectId !== nextProjectId

  const deactivated = previousProjectId != null && nextProjectId == null

  const staleFailedForProject =
    ar != null &&
    nextProjectId != null &&
    ar.projectId === nextProjectId &&
    isTerminalFailure(ar.status)

  const runBelongsToOtherProject =
    ar != null && nextProjectId != null && ar.projectId !== nextProjectId

  const runOrphaned = ar != null && nextProjectId == null

  if (projectChanged || deactivated || runBelongsToOtherProject || runOrphaned) {
    if (ar) {
      runStore.abortActiveRun()
    }
    runStore.clearActiveRunState()
    resetComposerSyncCursor()
    useComposerStore.getState().reset()
    useAgentStore.getState().setError(null)
    return
  }

  if (staleFailedForProject) {
    runStore.clearActiveRunState()
    resetComposerSyncCursor()
    if (composer.phase === 'error' || composer.runSource === 'autonomous') {
      useComposerStore.getState().reset()
    }
    useAgentStore.getState().setError(null)
  }
}
