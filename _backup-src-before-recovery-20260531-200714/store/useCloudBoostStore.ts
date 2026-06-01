import { create } from 'zustand'
import type { AIProviderResolution } from '@/lib/ai/types'
import type { CloudPromptEstimate } from '@/lib/ai/cloud-token-saver'

interface CloudBoostState {
  lastResolution: AIProviderResolution | null
  lastPromptEstimate: CloudPromptEstimate | null
  setLastResolution: (r: AIProviderResolution | null) => void
  setLastPromptEstimate: (e: CloudPromptEstimate | null) => void
}

export const useCloudBoostStore = create<CloudBoostState>((set) => ({
  lastResolution: null,
  lastPromptEstimate: null,
  setLastResolution: (lastResolution) => set({ lastResolution }),
  setLastPromptEstimate: (lastPromptEstimate) => set({ lastPromptEstimate }),
}))
