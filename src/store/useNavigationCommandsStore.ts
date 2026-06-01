import { create } from 'zustand'

export interface NavigationCommandHandlers {
  focusAgentTask?: (prefill?: string) => void
  startGeneratePatch?: () => void
  startNewAgentTask?: () => void
}

interface NavigationCommandsState {
  handlers: NavigationCommandHandlers
  setHandlers: (handlers: NavigationCommandHandlers) => void
  clearHandlers: () => void
}

export const useNavigationCommandsStore = create<NavigationCommandsState>((set, get) => ({
  handlers: {},
  setHandlers: (handlers) => {
    const prev = get().handlers
    if (
      prev.focusAgentTask === handlers.focusAgentTask &&
      prev.startGeneratePatch === handlers.startGeneratePatch &&
      prev.startNewAgentTask === handlers.startNewAgentTask
    ) {
      return
    }
    set({ handlers })
  },
  clearHandlers: () => {
    if (Object.keys(get().handlers).length === 0) return
    set({ handlers: {} })
  },
}))
