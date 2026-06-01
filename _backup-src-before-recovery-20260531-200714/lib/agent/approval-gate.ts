import type { AgentRun, AgentRunStatus } from '@/types/agent-run'

export type ApprovalGateCallbacks = {
  waitForApproval?: (message: string) => Promise<boolean>
}

/** Pause run until user approves via Composer review bar. */
export async function gateOnUserApproval(
  callbacks: ApprovalGateCallbacks,
  push: (partial: Partial<AgentRun>, status?: AgentRunStatus) => Promise<void>,
  stepId: string,
  message: string,
  partial?: Partial<AgentRun>
): Promise<boolean> {
  await push(
    {
      ...partial,
      status: 'waiting_user',
      pendingApproval: { stepId, message },
    },
    'waiting_user'
  )
  if (!callbacks.waitForApproval) return false
  return callbacks.waitForApproval(message)
}
