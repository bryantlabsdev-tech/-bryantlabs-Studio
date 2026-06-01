import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentRun, AgentResult } from '@/types/agent-run'
import { executeAgentRun, type RunEngineCallbacks, type RunEngineOptions } from '@/lib/agent/run-engine'
import {
  executeComposerFlow,
  type ComposerFlowResult,
} from '@/lib/agent/composer-flow'

export type { RunEngineCallbacks, RunEngineOptions } from '@/lib/agent/run-engine'

export type AgentPipelineKind = 'autonomous' | 'composer_manual'

/** Autonomous runs (tool-loop + run-engine). */
export async function startAutonomousAgentRun(
  run: AgentRun,
  options: RunEngineOptions,
  callbacks: RunEngineCallbacks
): Promise<AgentResult> {
  return executeAgentRun(run, options, callbacks)
}

/** Manual composer flow (plan → patches → review). */
export async function startComposerAgentRun(
  sessionId: string,
  project: ProjectProfile,
  settings: AppSettings,
  task: string,
  isErrorFix: boolean,
  options?: { skipBegin?: boolean }
): Promise<ComposerFlowResult> {
  return executeComposerFlow(sessionId, project, settings, task, isErrorFix, options)
}
