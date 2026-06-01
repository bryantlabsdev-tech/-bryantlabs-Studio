import type { AgentRun } from '@/types/agent-run'
import { deriveRunSummary } from '@/lib/agent/run-summary-engine'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import { useDesktopStore } from '@/store/useDesktopStore'

/** Attach a live-derived run summary without mutating unrelated fields. */
export function attachRunSummary(run: AgentRun): AgentRun {
  const projectPath =
    useDesktopStore.getState().repoPath ?? null
  const budget = getActiveAgentExecutionBudget()
  return {
    ...run,
    runSummary: deriveRunSummary(run, {
      projectPath,
      runBudgetLabel: budget.runLabel,
    }),
  }
}
