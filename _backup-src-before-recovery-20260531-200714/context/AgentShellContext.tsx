import { createContext, useContext, type ReactNode } from 'react'

export interface AgentShellContextValue {
  highlightPaths: string[]
  onAskAboutFile?: (path: string) => void
}

const AgentShellContext = createContext<AgentShellContextValue | null>(null)

export function AgentShellProvider({
  value,
  children,
}: {
  value: AgentShellContextValue
  children: ReactNode
}) {
  return (
    <AgentShellContext.Provider value={value}>{children}</AgentShellContext.Provider>
  )
}

export function useAgentShell(): AgentShellContextValue | null {
  return useContext(AgentShellContext)
}
