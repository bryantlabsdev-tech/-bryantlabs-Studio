/** Cursor-style loop phases for run telemetry. */
export type AgentCyclePhase = 'plan' | 'execute' | 'observe' | 'repair' | 'complete'

export function formatAgentCycleLog(phase: AgentCyclePhase, detail?: string): string {
  const base = `agentCycle=${phase}`
  return detail ? `${base} ${detail}` : base
}
