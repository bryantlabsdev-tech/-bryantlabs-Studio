import { create } from 'zustand'
import {
  isInlineCompletionEnabled,
  setInlineCompletionEnabled,
} from '@/lib/ide/inline-completion-config'

export type InlineCompletionStatus = 'idle' | 'loading' | 'ready' | 'error'

interface InlineCompletionState {
  enabled: boolean
  status: InlineCompletionStatus
  activeFilePath: string | null
  lastModel: string | null
  setEnabled: (enabled: boolean) => void
  setStatus: (status: InlineCompletionStatus, filePath?: string | null) => void
  setLastModel: (model: string | null) => void
  reset: () => void
}

export const useInlineCompletionStore = create<InlineCompletionState>((set) => ({
  enabled: isInlineCompletionEnabled(),
  status: 'idle',
  activeFilePath: null,
  lastModel: null,

  setEnabled: (enabled) => {
    setInlineCompletionEnabled(enabled)
    set({ enabled, status: enabled ? 'idle' : 'idle' })
  },

  setStatus: (status, filePath) =>
    set((s) => ({
      status,
      activeFilePath: filePath !== undefined ? filePath : s.activeFilePath,
    })),

  setLastModel: (model) => set({ lastModel: model }),

  reset: () => set({ status: 'idle', activeFilePath: null }),
}))
