import { create } from 'zustand'
import type { PerformanceTier, SmartResponseMode } from '@/lib/performance/tier'
import {
  getTierConfig,
  loadPerformanceTier,
  savePerformanceTier,
  estimateTokens,
} from '@/lib/performance/tier'
import {
  getAgentExecutionBudget,
  type AgentExecutionBudget,
} from '@/lib/agent/agent-execution-budget'
import { rankContextFiles, type RankedContextFile } from '@/lib/performance/context-ranker'

export interface PerformanceMetrics {
  label: string
  startedAt: number
  endedAt?: number
  durationMs?: number
  model?: string
  estimatedTokens?: number
  filesIncluded: string[]
  tier: PerformanceTier
  responseMode?: SmartResponseMode
}

interface PerformanceState {
  tier: PerformanceTier
  responseMode: SmartResponseMode | null
  rankedFiles: RankedContextFile[]
  thinking: boolean
  thinkingLabel: string
  lastMetrics: PerformanceMetrics | null
  indexBuildMs: number | null
  cacheStatus: string

  setTier: (tier: PerformanceTier) => void
  setResponseMode: (mode: SmartResponseMode | null) => void
  prepareContext: (projectId: string, query: string) => Promise<RankedContextFile[]>
  startRequest: (label: string, files: string[], model?: string) => void
  endRequest: (estimatedPromptChars: number) => void
  setIndexBuildMs: (ms: number) => void
  setCacheStatus: (status: string) => void
}

export const usePerformanceStore = create<PerformanceState>((set, get) => ({
  tier: loadPerformanceTier(),
  responseMode: null,
  rankedFiles: [],
  thinking: false,
  thinkingLabel: '',
  lastMetrics: null,
  indexBuildMs: null,
  cacheStatus: 'Ready',

  setTier: (tier) => {
    savePerformanceTier(tier)
    set({ tier })
  },

  setResponseMode: (mode) => set({ responseMode: mode }),

  prepareContext: async (projectId, query) => {
    const tier = get().tier
    set({ thinking: true, thinkingLabel: 'Selecting context…' })
    const ranked = await rankContextFiles(projectId, query, tier)
    set({
      rankedFiles: ranked,
      thinking: false,
      thinkingLabel: ranked.length
        ? `Using ${ranked.length} file${ranked.length !== 1 ? 's' : ''}`
        : '',
    })
    return ranked
  },

  startRequest: (label, files, model) => {
    const tier = get().tier
    set({
      thinking: true,
      thinkingLabel: `Thinking with ${files.length} file${files.length !== 1 ? 's' : ''}…`,
      lastMetrics: {
        label,
        startedAt: Date.now(),
        filesIncluded: files,
        tier,
        responseMode: get().responseMode ?? undefined,
        model,
      },
    })
  },

  endRequest: (estimatedPromptChars) => {
    const m = get().lastMetrics
    if (!m) {
      set({ thinking: false, thinkingLabel: '' })
      return
    }
    const endedAt = Date.now()
    set({
      thinking: false,
      thinkingLabel: '',
      lastMetrics: {
        ...m,
        endedAt,
        durationMs: endedAt - m.startedAt,
        estimatedTokens: estimateTokens(' '.repeat(estimatedPromptChars)),
      },
    })
  },

  setIndexBuildMs: (ms) => set({ indexBuildMs: ms }),
  setCacheStatus: (status) => set({ cacheStatus: status }),
}))

export function getActiveTierConfig() {
  return getTierConfig(usePerformanceStore.getState().tier)
}

export function getActiveAgentExecutionBudget(): AgentExecutionBudget {
  return getAgentExecutionBudget(usePerformanceStore.getState().tier)
}
