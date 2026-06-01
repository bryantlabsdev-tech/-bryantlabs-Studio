import { create } from 'zustand'
import type { ProviderHealthState } from '@/lib/ai/provider-status'

export interface ProviderConnectionTestSnapshot {
  state: ProviderHealthState
  statusText: string
  testedAt: number
}

const SNAPSHOT_TTL_MS = 15 * 60 * 1000

interface ProviderConnectionTestState {
  gemini: ProviderConnectionTestSnapshot | null
  setGeminiSnapshot: (snapshot: ProviderConnectionTestSnapshot | null) => void
  getFreshGeminiSnapshot: () => ProviderConnectionTestSnapshot | null
}

export const useProviderConnectionTestStore = create<ProviderConnectionTestState>(
  (set, get) => ({
    gemini: null,
    setGeminiSnapshot: (gemini) => set({ gemini }),
    getFreshGeminiSnapshot: () => {
      const snap = get().gemini
      if (!snap) return null
      if (Date.now() - snap.testedAt > SNAPSHOT_TTL_MS) return null
      return snap
    },
  })
)
