import type { AppSettings } from '@/types'
import type { ProjectProfile } from '@/types'
import type { AgentProviderOverride } from '@/types/agent-run'
import { getAgentApprovalMode, toRunApprovalMode } from '@/lib/agent/approval-mode'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { canResumeRunWithFollowUp } from '@/lib/agent/run-follow-up'
import { useComposerStore } from '@/store/useComposerStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { requireElectronDesktop } from '@/lib/local-runtime'
import {
  parseAtMentions,
  resolveAtMentions,
  buildMentionsPromptNote,
} from '@/lib/agent/tool-loop/mentions'
import {
  AgentRunPreflightError,
  ensureProjectReadyForAgentRun,
} from '@/lib/agent/agent-run-preflight'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { isSubstantiveUserPrompt, logPlannerSkipped } from '@/lib/agent/user-prompt'

export interface RunAgentGoalOptions {
  project: ProjectProfile
  settings: AppSettings
  sessionId: string
  objective: string
  isErrorFix?: boolean
  providerOverride?: AgentProviderOverride
}

/**
 * Primary Cursor Agent entry: one goal → autonomous loop until done or needs user.
 */
export async function runAgentGoal(opts: RunAgentGoalOptions): Promise<void> {
  const { project, settings, sessionId, objective, isErrorFix, providerOverride } = opts
  let trimmed = objective.trim()
  if (!isSubstantiveUserPrompt(trimmed)) {
    logPlannerSkipped(trimmed ? 'placeholder' : 'empty', trimmed)
    return
  }

  const mentionPaths = await resolveAtMentions(project.id, parseAtMentions(trimmed))
  if (mentionPaths.length) {
    trimmed = `${trimmed}${buildMentionsPromptNote(mentionPaths)}`
  }

  requireElectronDesktop('Run Agent')

  try {
    await ensureProjectReadyForAgentRun({
      projectId: project.id,
      objective: trimmed,
      allowEmptyIndex: isGreenfieldCreatePrompt(trimmed),
    })
  } catch (e) {
    if (e instanceof AgentRunPreflightError) {
      throw new Error(`${e.message}\n\n${e.suggestedAction}`)
    }
    throw e
  }

  const approvalMode = toRunApprovalMode(getAgentApprovalMode())
  const composer = useComposerStore.getState()
  composer.beginAutonomousSession(trimmed)

  useDesktopStore.getState().setAgentPanelOpen(true)

  const runStore = useAgentRunStore.getState()
  const active = runStore.activeRun
  if (
    canResumeRunWithFollowUp(active) &&
    active?.sessionId === sessionId &&
    !isErrorFix
  ) {
    await runStore.resumeAutonomousRun({
      project,
      settings,
      followUpMessage: trimmed,
      isErrorFix,
    })
    return
  }

  await runStore.startAutonomousRun({
    project,
    settings,
    sessionId,
    objective: trimmed,
    isErrorFix,
    approvalMode,
    providerOverride,
  })
}
