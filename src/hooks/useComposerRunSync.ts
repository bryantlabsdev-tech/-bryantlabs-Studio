import { useEffect } from 'react'
import { syncComposerFromRun } from '@/lib/agent/composer-sync'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import type { AgentPatch } from '@/types/agent'

/** Keeps composer phase/review state aligned with the autonomous run engine. */
export function useComposerRunSync(patches: AgentPatch[]) {
  const activeRun = useAgentRunStore((s) => s.activeRun)

  useEffect(() => {
    if (!activeRun) return
    const patchList = patches.length ? patches : activeRun.patches
    syncComposerFromRun(activeRun, patchList)
  }, [activeRun, patches])
}
